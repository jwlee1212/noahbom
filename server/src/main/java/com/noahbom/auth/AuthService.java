package com.noahbom.auth;

import com.noahbom.auth.AuthDtos.SignupRequest;
import com.noahbom.common.ApiException;
import com.noahbom.common.Tokens;
import com.noahbom.config.NoahbomProperties;
import com.noahbom.mail.Mailer;
import com.noahbom.user.User;
import com.noahbom.user.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {
    static final Duration RESET_TTL = Duration.ofMinutes(30);
    /** 같은 계정의 재설정 메일은 15분에 3통까지. */
    static final int RESET_PER_WINDOW = 3;
    static final Duration RESET_WINDOW = Duration.ofMinutes(15);

    private final UserRepository users;
    private final PasswordResetTokenRepository resetTokens;
    private final PasswordEncoder encoder;
    private final LoginAttemptLimiter limiter;
    private final Mailer mailer;
    private final NoahbomProperties props;
    private final Clock clock;
    /** 없는 이메일로 로그인할 때도 비슷한 시간이 걸리게 비교용으로 쓰는 해시. */
    private final String dummyHash;

    public AuthService(UserRepository users, PasswordResetTokenRepository resetTokens, PasswordEncoder encoder,
                       LoginAttemptLimiter limiter, Mailer mailer, NoahbomProperties props) {
        this.users = users;
        this.resetTokens = resetTokens;
        this.encoder = encoder;
        this.limiter = limiter;
        this.mailer = mailer;
        this.props = props;
        this.clock = Clock.systemUTC();
        this.dummyHash = encoder.encode("noahbom-dummy-password-1");
    }

    @Transactional
    public User signup(SignupRequest req) {
        String email = Emails.normalize(req.email());
        PasswordPolicy.require(req.password(), "password");
        if (users.existsByEmail(email)) throw emailTaken();
        try {
            return users.saveAndFlush(new User(email, encoder.encode(req.password()), req.nickname().trim(),
                    req.researchConsent(), clock.instant()));
        } catch (DataIntegrityViolationException e) {
            throw emailTaken();
        }
    }

    private static ApiException emailTaken() {
        return new ApiException(HttpStatus.CONFLICT, "EMAIL_TAKEN", "이미 가입한 이메일이에요. 로그인해 주세요", Map.of("field", "email"));
    }

    @Transactional
    public User authenticate(String rawEmail, String password) {
        String email = Emails.normalize(rawEmail);
        Duration blocked = limiter.blockedFor(email);
        if (blocked != null) {
            long minutes = Math.max(1, (blocked.toSeconds() + 59) / 60);
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS",
                    "로그인 시도가 많아 잠시 막았어요. " + minutes + "분 뒤에 다시 해 주세요");
        }
        Optional<User> found = users.findByEmail(email);
        boolean ok = found.map(u -> encoder.matches(password, u.getPasswordHash()))
                .orElseGet(() -> { encoder.matches(password, dummyHash); return false; });
        if (!ok) {
            limiter.failed(email);
            throw new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "이메일 또는 비밀번호가 맞지 않아요");
        }
        limiter.succeeded(email);
        User u = found.get();
        u.setLastLoginAt(clock.instant());
        return u;
    }

    /** 가입 여부와 상관없이 같은 결과를 돌려준다(이메일 존재 여부 노출 방지). */
    @Transactional
    public void requestReset(String rawEmail) {
        String email = Emails.normalize(rawEmail);
        Instant now = clock.instant();
        users.findByEmail(email).ifPresent(u -> {
            if (resetTokens.countByUserIdAndCreatedAtAfter(u.getId(), now.minus(RESET_WINDOW)) >= RESET_PER_WINDOW) return;
            String raw = Tokens.random(32);
            resetTokens.save(new PasswordResetToken(u.getId(), Tokens.sha256(raw), now, now.plus(RESET_TTL)));
            String link = props.baseUrl() + "/reset-password?token=" + raw;
            mailer.send(u.getEmail(), "[놓아봄] 비밀번호를 다시 정해 주세요", String.join("\n",
                    u.getNickname() + "님, 놓아봄 비밀번호를 다시 정하는 링크예요.",
                    "30분 안에 아래 링크를 눌러 새 비밀번호를 정해 주세요. 링크는 한 번만 쓸 수 있어요.",
                    "",
                    link,
                    "",
                    "요청하지 않았다면 이 메일은 무시해 주세요. 비밀번호는 바뀌지 않아요."));
        });
    }

    @Transactional(readOnly = true)
    public boolean resetTokenValid(String raw) {
        return raw != null && resetTokens.findByTokenHash(Tokens.sha256(raw)).map(t -> t.usable(clock.instant())).orElse(false);
    }

    /** 새 비밀번호를 정하고, 바뀐 사용자를 돌려준다(호출한 쪽에서 모든 세션을 지운다). */
    @Transactional
    public User resetPassword(String raw, String password) {
        Instant now = clock.instant();
        PasswordResetToken t = resetTokens.findByTokenHash(Tokens.sha256(raw))
                .filter(x -> x.usable(now))
                .orElseThrow(() -> ApiException.badRequest("RESET_TOKEN_INVALID", "링크가 만료됐거나 이미 쓰였어요. 비밀번호 찾기를 다시 해 주세요"));
        PasswordPolicy.require(password, "password");
        User u = users.findById(t.getUserId())
                .orElseThrow(() -> ApiException.badRequest("RESET_TOKEN_INVALID", "링크가 만료됐거나 이미 쓰였어요. 비밀번호 찾기를 다시 해 주세요"));
        u.changePassword(encoder.encode(password), now);
        t.markUsed(now);
        resetTokens.deleteByUserId(u.getId());
        limiter.succeeded(u.getEmail());
        return u;
    }

    @Transactional
    public void changePassword(User u, String current, String next) {
        if (!encoder.matches(current, u.getPasswordHash())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "WRONG_PASSWORD", "지금 비밀번호가 맞지 않아요", Map.of("field", "currentPassword"));
        }
        PasswordPolicy.require(next, "newPassword");
        if (encoder.matches(next, u.getPasswordHash())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "SAME_PASSWORD", "지금 쓰는 비밀번호와 다르게 정해 주세요", Map.of("field", "newPassword"));
        }
        u.changePassword(encoder.encode(next), clock.instant());
        users.save(u);
    }

    public boolean passwordMatches(User u, String password) {
        return password != null && encoder.matches(password, u.getPasswordHash());
    }

    @Scheduled(fixedDelay = 3_600_000)
    @Transactional
    public void purgeExpiredResetTokens() {
        resetTokens.deleteExpired(clock.instant().minus(Duration.ofDays(1)));
    }
}
