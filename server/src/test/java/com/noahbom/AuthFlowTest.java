package com.noahbom;

import static org.assertj.core.api.Assertions.assertThat;

import com.noahbom.config.SessionConfig;
import java.util.Map;
import org.junit.jupiter.api.Test;

class AuthFlowTest extends TestBase {

    @Test
    void 처음_방문하면_로그인_안_됨이고_CSRF_쿠키를_받는다() {
        Browser b = new Browser(mvc, om);
        Browser.Res r = b.get("/api/auth/me");
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.body().path("user").isMissingNode() || r.body().path("user").isNull()).isTrue();
        assertThat(b.cookies).containsKey("XSRF-TOKEN");
    }

    @Test
    void CSRF_헤더가_없으면_막는다() {
        Browser b = browser();
        b.sendCsrf = false;
        Browser.Res r = b.post("/api/auth/signup", signupBody(email(), PASSWORD));
        assertThat(r.status()).isEqualTo(403);
        assertThat(r.text("code")).isEqualTo("FORBIDDEN");
    }

    @Test
    void 가입_입력을_검사한다() {
        Browser b = browser();
        Map<String, Object> body = signupBody("not-an-email", "short");
        body.put("agreeTerms", false);
        Browser.Res r = b.post("/api/auth/signup", body);
        assertThat(r.status()).isEqualTo(400);
        assertThat(r.body().path("fields").path("email").asText()).isEqualTo("이메일 형식을 확인해 주세요");
        assertThat(r.body().path("fields").path("agreeTerms").asText()).isEqualTo("이용약관에 동의해 주세요");

        Browser.Res weak = b.post("/api/auth/signup", signupBody(email(), "onlyletters"));
        assertThat(weak.status()).isEqualTo(400);
        assertThat(weak.text("code")).isEqualTo("WEAK_PASSWORD");
        assertThat(weak.text("message")).isEqualTo("영문과 숫자를 섞어 주세요");
    }

    @Test
    void 가입하면_바로_로그인되고_같은_이메일은_다시_가입할_수_없다() {
        String email = email();
        Browser b = signedUp(email);
        assertThat(b.cookies).containsKey(SessionConfig.COOKIE_NAME);
        Browser.Res me = b.get("/api/auth/me");
        assertThat(me.body().path("user").path("email").asText()).isEqualTo(email);
        assertThat(me.body().path("user").path("passwordHash").isMissingNode()).isTrue();

        Browser.Res again = browser().post("/api/auth/signup", signupBody(email.toUpperCase(), PASSWORD));
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.text("code")).isEqualTo("EMAIL_TAKEN");
    }

    @Test
    void 로그아웃하면_세션이_사라진다() {
        Browser b = signedUp(email());
        assertThat(b.post("/api/auth/logout", null).status()).isEqualTo(204);
        assertThat(b.get("/api/auth/me").body().path("user").isMissingNode()).isTrue();
        assertThat(b.get("/api/rooms").status()).isEqualTo(401);
    }

    @Test
    void 다섯_번_틀리면_잠시_막는다() {
        String email = email();
        signedUp(email);
        Browser b = browser();
        for (int i = 0; i < 5; i++) {
            Browser.Res r = b.post("/api/auth/login", Map.of("email", email, "password", "wrong123", "remember", false));
            assertThat(r.status()).isEqualTo(401);
            assertThat(r.text("message")).isEqualTo("이메일 또는 비밀번호가 맞지 않아요");
        }
        Browser.Res locked = b.post("/api/auth/login", Map.of("email", email, "password", PASSWORD, "remember", false));
        assertThat(locked.status()).isEqualTo(429);
        assertThat(locked.text("message")).startsWith("로그인 시도가 많아 잠시 막았어요");
    }

    @Test
    void 없는_이메일도_같은_문장으로_거절한다() {
        Browser.Res r = browser().post("/api/auth/login", Map.of("email", email(), "password", PASSWORD, "remember", false));
        assertThat(r.status()).isEqualTo(401);
        assertThat(r.text("message")).isEqualTo("이메일 또는 비밀번호가 맞지 않아요");
    }

    @Test
    void 로그인_상태_유지를_고르면_쿠키가_30일_남는다() {
        String email = email();
        signedUp(email);
        Browser b = browser();
        Browser.Res r = b.post("/api/auth/login", Map.of("email", email, "password", PASSWORD, "remember", true));
        assertThat(r.status()).isEqualTo(200);
        String session = r.setCookies().stream().filter(c -> c.startsWith(SessionConfig.COOKIE_NAME)).findFirst().orElseThrow();
        assertThat(session).contains("Max-Age=2592000").contains("HttpOnly").contains("SameSite=Lax");

        Browser plain = browser();
        Browser.Res r2 = plain.post("/api/auth/login", Map.of("email", email, "password", PASSWORD, "remember", false));
        String c2 = r2.setCookies().stream().filter(c -> c.startsWith(SessionConfig.COOKIE_NAME)).findFirst().orElseThrow();
        assertThat(c2).doesNotContain("Max-Age");
    }

    @Test
    void 비밀번호를_잊으면_메일_링크로_다시_정하고_모든_기기가_로그아웃된다() {
        String email = email();
        Browser other = signedUp(email);

        Browser b = browser();
        Browser.Res forgot = b.post("/api/auth/password/forgot", Map.of("email", email));
        assertThat(forgot.status()).isEqualTo(202);
        Browser.Res unknown = b.post("/api/auth/password/forgot", Map.of("email", email()));
        assertThat(unknown.body()).isEqualTo(forgot.body());

        String token = latestResetToken(b, email);
        assertThat(b.get("/api/auth/password/reset/check?token=" + token).body().path("valid").asBoolean()).isTrue();
        assertThat(b.get("/api/auth/password/reset/check?token=nope").body().path("valid").asBoolean()).isFalse();

        Browser.Res weak = b.post("/api/auth/password/reset", Map.of("token", token, "password", "1234"));
        assertThat(weak.status()).isEqualTo(400);

        Browser.Res ok = b.post("/api/auth/password/reset", Map.of("token", token, "password", "newpass99"));
        assertThat(ok.status()).isEqualTo(204);
        Browser.Res reuse = b.post("/api/auth/password/reset", Map.of("token", token, "password", "another99"));
        assertThat(reuse.status()).isEqualTo(400);
        assertThat(reuse.text("code")).isEqualTo("RESET_TOKEN_INVALID");

        assertThat(other.get("/api/auth/me").body().path("user").isMissingNode()).isTrue();
        assertThat(browser().post("/api/auth/login", Map.of("email", email, "password", PASSWORD, "remember", false)).status()).isEqualTo(401);
        assertThat(browser().post("/api/auth/login", Map.of("email", email, "password", "newpass99", "remember", false)).status()).isEqualTo(200);
    }

    @Test
    void 비밀번호를_바꾸면_지금_기기만_남는다() {
        String email = email();
        Browser here = signedUp(email);
        Browser there = loggedIn(email, PASSWORD);

        Browser.Res wrong = here.post("/api/account/password", Map.of("currentPassword", "nope1234", "newPassword", "fresh2025"));
        assertThat(wrong.status()).isEqualTo(400);
        assertThat(wrong.text("code")).isEqualTo("WRONG_PASSWORD");

        Browser.Res same = here.post("/api/account/password", Map.of("currentPassword", PASSWORD, "newPassword", PASSWORD));
        assertThat(same.text("code")).isEqualTo("SAME_PASSWORD");

        assertThat(here.post("/api/account/password", Map.of("currentPassword", PASSWORD, "newPassword", "fresh2025")).status()).isEqualTo(204);
        assertThat(here.get("/api/auth/me").body().path("user").path("email").asText()).isEqualTo(email);
        assertThat(there.get("/api/auth/me").body().path("user").isMissingNode()).isTrue();
    }
}
