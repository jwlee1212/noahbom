package com.noahbom;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class AccountTest extends TestBase {

    @Test
    void 계정_정보와_닉네임_동의를_바꾼다() {
        Browser b = signedUp(email());
        b.post("/api/rooms", roomBody("방"));
        Browser.Res acc = b.get("/api/account");
        assertThat(acc.body().path("stats").path("rooms").asInt()).isEqualTo(1);
        Browser.Res upd = b.patch("/api/account", Map.of("nickname", "노아짱", "researchConsent", true));
        assertThat(upd.body().path("user").path("nickname").asText()).isEqualTo("노아짱");
        assertThat(upd.body().path("user").path("researchConsent").asBoolean()).isTrue();
        assertThat(b.patch("/api/account", Map.of("nickname", "<script>")).status()).isEqualTo(400);
    }

    @Test
    void 실험_기록은_동의했을_때만_남는다() {
        Map<String, Object> batch = Map.of("anonId", "a1", "sessionId", "s1", "consent", false,
                "events", List.of(Map.of("type", "drag", "at", 1_700_000_000_000L, "data", Map.of("kind", "desk"))));
        Browser guest = browser();
        assertThat(guest.post("/api/events", batch).body().path("stored").asInt()).isZero();
        Map<String, Object> agreed = Map.of("anonId", "a1", "sessionId", "s1", "consent", true,
                "events", List.of(Map.of("type", "drag"), Map.of("type", "drop")));
        assertThat(guest.post("/api/events", agreed).body().path("stored").asInt()).isEqualTo(2);

        Browser user = signedUp(email());
        assertThat(user.post("/api/events", agreed).body().path("stored").asInt()).isZero(); // 가입 때 동의 안 함
        user.patch("/api/account", Map.of("researchConsent", true));
        assertThat(user.post("/api/events", batch).body().path("stored").asInt()).isEqualTo(1);
        assertThat(user.get("/api/account").body().path("stats").path("events").asInt()).isEqualTo(1);
    }

    @Test
    void 내_데이터를_내려받는다() {
        String email = email();
        Browser b = signedUp(email);
        b.post("/api/rooms", roomBody("내려받을 방"));
        Browser.Res r = b.get("/api/account/export");
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.body().path("account").path("email").asText()).isEqualTo(email);
        assertThat(r.body().path("rooms").get(0).path("name").asText()).isEqualTo("내려받을 방");
        assertThat(r.body().path("rooms").get(0).path("data").path("room").path("depth").asInt()).isEqualTo(300);
        assertThat(r.body().toString()).doesNotContain("passwordHash");
    }

    @Test
    void 탈퇴하면_모든_데이터와_세션이_사라진다() {
        String email = email();
        Browser b = signedUp(email);
        Browser otherDevice = loggedIn(email, PASSWORD);
        long id = b.post("/api/rooms", roomBody("지울 방")).body().path("id").asLong();
        String token = b.post("/api/rooms/" + id + "/shares", Map.of("snapshot", Map.of("x", 1))).text("token");
        b.patch("/api/account", Map.of("researchConsent", true));
        b.post("/api/events", Map.of("consent", true, "events", List.of(Map.of("type", "drag"))));

        Browser.Res wrong = b.delete("/api/account", Map.of("password", "nope1234", "confirm", true));
        assertThat(wrong.status()).isEqualTo(400);
        assertThat(wrong.text("code")).isEqualTo("WRONG_PASSWORD");
        Browser.Res noConfirm = b.delete("/api/account", Map.of("password", PASSWORD, "confirm", false));
        assertThat(noConfirm.status()).isEqualTo(400);

        assertThat(b.delete("/api/account", Map.of("password", PASSWORD, "confirm", true)).status()).isEqualTo(204);

        assertThat(b.get("/api/auth/me").body().path("user").isMissingNode()).isTrue();
        assertThat(otherDevice.get("/api/auth/me").body().path("user").isMissingNode()).isTrue();
        assertThat(otherDevice.get("/api/rooms").status()).isEqualTo(401);
        assertThat(browser().get("/api/shares/" + token).status()).isEqualTo(404);
        assertThat(browser().post("/api/auth/login", Map.of("email", email, "password", PASSWORD, "remember", false)).status()).isEqualTo(401);
        // 같은 이메일로 다시 가입할 수 있다(남은 데이터 없음).
        Browser again = signedUp(email);
        assertThat(again.get("/api/rooms").body().size()).isZero();
        assertThat(again.get("/api/account").body().path("stats").path("events").asInt()).isZero();
    }
}
