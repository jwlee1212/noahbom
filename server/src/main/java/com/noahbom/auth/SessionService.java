package com.noahbom.auth;

import com.noahbom.config.NoahbomProperties;
import com.noahbom.config.SessionConfig;
import com.noahbom.user.User;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.time.Duration;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.stereotype.Service;

/**
 * 로그인 세션을 만들고 없앤다.
 * 세션은 Spring Session JDBC에 저장되고 principal 이름은 사용자 id다. 그래서 한 사용자의 모든 세션을 찾아 지울 수 있다.
 */
@Service
public class SessionService {
    private final SecurityContextRepository contextRepository;
    private final CookieCsrfTokenRepository csrfRepository;
    private final FindByIndexNameSessionRepository<? extends Session> sessions;
    private final NoahbomProperties props;

    public SessionService(SecurityContextRepository contextRepository, CookieCsrfTokenRepository csrfRepository,
                          FindByIndexNameSessionRepository<? extends Session> sessions, NoahbomProperties props) {
        this.contextRepository = contextRepository;
        this.csrfRepository = csrfRepository;
        this.sessions = sessions;
        this.props = props;
    }

    public void establish(User user, boolean remember, HttpServletRequest request, HttpServletResponse response) {
        // 세션 고정 공격 방지: 로그인 전에 쓰던 세션이 있으면 ID를 바꾼다.
        if (request.getSession(false) != null) request.changeSessionId();
        SecurityContext ctx = SecurityContextHolder.createEmptyContext();
        ctx.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(
                String.valueOf(user.getId()), null, AuthorityUtils.createAuthorityList("ROLE_USER")));
        SecurityContextHolder.setContext(ctx);
        contextRepository.saveContext(ctx, request, response);
        HttpSession session = request.getSession();
        if (remember) {
            session.setMaxInactiveInterval((int) Duration.ofDays(props.session().rememberDays()).toSeconds());
            request.setAttribute(SessionConfig.REMEMBER_ATTR, true);
        }
        rotateCsrf(request, response);
    }

    public void clear(HttpServletRequest request, HttpServletResponse response) {
        HttpSession session = request.getSession(false);
        if (session != null) session.invalidate();
        SecurityContextHolder.clearContext();
        rotateCsrf(request, response);
    }

    /** 이 사용자의 모든 세션을 지운다. keepSessionId가 있으면 그 세션은 남긴다(비밀번호를 바꾼 지금 기기). */
    public int invalidateAll(Long userId, String keepSessionId) {
        var found = sessions.findByPrincipalName(String.valueOf(userId)).keySet();
        int n = 0;
        for (String id : found) {
            if (id.equals(keepSessionId)) continue;
            sessions.deleteById(id);
            n++;
        }
        return n;
    }

    public String currentSessionId(HttpServletRequest request) {
        HttpSession s = request.getSession(false);
        return s == null ? null : s.getId();
    }

    private void rotateCsrf(HttpServletRequest request, HttpServletResponse response) {
        csrfRepository.saveToken(csrfRepository.generateToken(request), request, response);
    }
}
