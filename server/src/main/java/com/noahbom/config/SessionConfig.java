package com.noahbom.config;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.session.web.http.CookieSerializer;
import org.springframework.session.web.http.DefaultCookieSerializer;

/**
 * 세션 쿠키: HttpOnly, SameSite=Lax.
 * "로그인 상태 유지"를 고른 로그인 요청에서만 쿠키 수명을 30일로 정한다(나머지는 브라우저를 닫으면 사라지는 쿠키).
 */
@Configuration
public class SessionConfig {

    public static final String COOKIE_NAME = "NOAHBOM_SESSION";
    /** 로그인 요청에 이 속성이 있으면 오래 가는 쿠키를 쓴다. */
    public static final String REMEMBER_ATTR = SessionConfig.class.getName() + ".REMEMBER";

    @Bean
    CookieSerializer cookieSerializer(NoahbomProperties props) {
        DefaultCookieSerializer base = new DefaultCookieSerializer();
        base.setCookieName(COOKIE_NAME);
        base.setCookiePath("/");
        base.setUseHttpOnlyCookie(true);
        base.setSameSite("Lax");
        int rememberSeconds = (int) Duration.ofDays(props.session().rememberDays()).toSeconds();
        return new CookieSerializer() {
            @Override
            public void writeCookieValue(CookieValue value) {
                boolean clearing = value.getCookieValue() == null || value.getCookieValue().isEmpty();
                if (!clearing && value.getRequest().getAttribute(REMEMBER_ATTR) != null) value.setCookieMaxAge(rememberSeconds);
                base.writeCookieValue(value);
            }

            @Override
            public List<String> readCookieValues(HttpServletRequest request) {
                return base.readCookieValues(request);
            }
        };
    }
}
