package com.noahbom.auth;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 같은 이메일로 연속 5번 틀리면 5분 동안 로그인을 막는다(무차별 대입 방지).
 * 서버 한 대 기준의 메모리 구현이다. 여러 대로 늘리면 DB나 Redis로 옮긴다.
 */
@Component
public class LoginAttemptLimiter {
    static final int MAX_FAILURES = 5;
    static final Duration LOCK = Duration.ofMinutes(5);
    static final Duration FORGET = Duration.ofMinutes(15);

    private record Attempt(int failures, Instant lastFailure, Instant lockedUntil) {}

    private final Map<String, Attempt> attempts = new ConcurrentHashMap<>();
    private final Clock clock;

    public LoginAttemptLimiter() {
        this(Clock.systemUTC());
    }

    LoginAttemptLimiter(Clock clock) {
        this.clock = clock;
    }

    /** 막혀 있으면 남은 시간, 아니면 null. */
    public Duration blockedFor(String key) {
        Attempt a = attempts.get(key);
        if (a == null || a.lockedUntil() == null) return null;
        Duration left = Duration.between(clock.instant(), a.lockedUntil());
        return left.isNegative() || left.isZero() ? null : left;
    }

    public void failed(String key) {
        Instant now = clock.instant();
        attempts.compute(key, (k, a) -> {
            if (a == null || a.lastFailure().plus(FORGET).isBefore(now) || (a.lockedUntil() != null && a.lockedUntil().isBefore(now))) {
                a = new Attempt(0, now, null);
            }
            int n = a.failures() + 1;
            return new Attempt(n, now, n >= MAX_FAILURES ? now.plus(LOCK) : null);
        });
    }

    public void succeeded(String key) {
        attempts.remove(key);
    }

    @Scheduled(fixedDelay = 600_000)
    void cleanUp() {
        Instant now = clock.instant();
        attempts.entrySet().removeIf(e -> e.getValue().lastFailure().plus(FORGET).isBefore(now)
                && (e.getValue().lockedUntil() == null || e.getValue().lockedUntil().isBefore(now)));
    }
}
