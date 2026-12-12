package com.noahbom;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class RoomApiTest extends TestBase {

    @Test
    void 로그인하지_않으면_방을_볼_수_없다() {
        Browser.Res r = browser().get("/api/rooms");
        assertThat(r.status()).isEqualTo(401);
        assertThat(r.text("message")).isEqualTo("다시 로그인해 주세요");
    }

    @Test
    void 방을_만들고_고치고_지운다() {
        Browser b = signedUp(email());
        Browser.Res created = b.post("/api/rooms", roomBody("내 방"));
        assertThat(created.status()).isEqualTo(201);
        long id = created.body().path("id").asLong();
        long v0 = created.body().path("version").asLong();
        assertThat(created.body().path("data").path("room").path("width").asInt()).isEqualTo(320);

        JsonNode list = b.get("/api/rooms").body();
        assertThat(list.size()).isEqualTo(1);
        assertThat(list.get(0).path("preview").path("issues").asInt()).isEqualTo(1);
        assertThat(list.get(0).path("data").isMissingNode()).isTrue();

        Map<String, Object> upd = roomBody("창가 책상안");
        upd.put("version", v0);
        Browser.Res saved = b.put("/api/rooms/" + id, upd);
        assertThat(saved.status()).isEqualTo(200);
        assertThat(saved.body().path("name").asText()).isEqualTo("창가 책상안");
        long v1 = saved.body().path("version").asLong();
        assertThat(v1).isGreaterThan(v0);

        // 다른 기기가 옛 버전으로 저장하면 충돌
        Browser.Res stale = b.put("/api/rooms/" + id, upd);
        assertThat(stale.status()).isEqualTo(409);
        assertThat(stale.text("code")).isEqualTo("VERSION_CONFLICT");
        assertThat(stale.body().path("extra").path("version").asLong()).isEqualTo(v1);

        assertThat(b.patch("/api/rooms/" + id, Map.of("name", "새 이름")).body().path("name").asText()).isEqualTo("새 이름");
        Browser.Res dup = b.post("/api/rooms/" + id + "/duplicate", null);
        assertThat(dup.status()).isEqualTo(201);
        assertThat(dup.body().path("name").asText()).isEqualTo("새 이름 사본");

        assertThat(b.delete("/api/rooms/" + id, null).status()).isEqualTo(204);
        assertThat(b.get("/api/rooms/" + id).status()).isEqualTo(404);
        assertThat(b.get("/api/rooms").body().size()).isEqualTo(1);
    }

    @Test
    void 남의_방은_있는지도_알_수_없다() {
        Browser alice = signedUp(email());
        long id = alice.post("/api/rooms", roomBody("앨리스 방")).body().path("id").asLong();
        Browser bob = signedUp(email());
        assertThat(bob.get("/api/rooms/" + id).status()).isEqualTo(404);
        Map<String, Object> upd = roomBody("훔치기");
        upd.put("version", 0);
        assertThat(bob.put("/api/rooms/" + id, upd).status()).isEqualTo(404);
        assertThat(bob.delete("/api/rooms/" + id, null).status()).isEqualTo(404);
        assertThat(bob.post("/api/rooms/" + id + "/shares", Map.of("snapshot", Map.of("a", 1))).status()).isEqualTo(404);
    }

    @Test
    void 방_개수와_크기를_제한한다() {
        Browser b = signedUp(email());
        for (int i = 0; i < 5; i++) assertThat(b.post("/api/rooms", roomBody("방 " + i)).status()).isEqualTo(201);
        Browser.Res over = b.post("/api/rooms", roomBody("하나 더"));
        assertThat(over.status()).isEqualTo(409);
        assertThat(over.text("code")).isEqualTo("ROOM_LIMIT");

        Browser c = signedUp(email());
        Map<String, Object> big = roomBody("큰 방");
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("blob", "x".repeat(600_000));
        big.put("data", data);
        assertThat(c.post("/api/rooms", big).status()).isEqualTo(413);
        Map<String, Object> notObject = roomBody("배열");
        notObject.put("data", new int[] {1, 2});
        assertThat(c.post("/api/rooms", notObject).status()).isEqualTo(400);
    }

    @Test
    void 공유_링크는_로그인_없이_열리고_끄면_닫힌다() {
        Browser b = signedUp(email());
        long id = b.post("/api/rooms", roomBody("공유할 방")).body().path("id").asLong();
        Browser.Res share = b.post("/api/rooms/" + id + "/shares",
                Map.of("title", "창가 책상안", "snapshot", Map.of("room", Map.of("width", 320), "summary", new String[] {"책상을 옮겼어요"})));
        assertThat(share.status()).isEqualTo(201);
        String token = share.text("token");
        assertThat(token).hasSizeGreaterThanOrEqualTo(20);

        Browser guest = browser();
        Browser.Res open = guest.get("/api/shares/" + token);
        assertThat(open.status()).isEqualTo(200);
        assertThat(open.text("title")).isEqualTo("창가 책상안");
        assertThat(open.body().path("snapshot").path("summary").get(0).asText()).isEqualTo("책상을 옮겼어요");
        assertThat(open.body().toString()).doesNotContain("@example.com");

        assertThat(b.get("/api/rooms/" + id + "/shares").body().size()).isEqualTo(1);
        assertThat(b.delete("/api/rooms/" + id + "/shares/" + token, null).status()).isEqualTo(204);
        Browser.Res closed = guest.get("/api/shares/" + token);
        assertThat(closed.status()).isEqualTo(404);
        assertThat(closed.text("message")).isEqualTo("이 링크는 더 이상 열 수 없어요");

        String token2 = b.post("/api/rooms/" + id + "/shares", Map.of("snapshot", Map.of("x", 1))).text("token");
        assertThat(guest.get("/api/shares/" + token2).text("title")).isEqualTo("공유할 방");
        b.delete("/api/rooms/" + id, null);
        assertThat(guest.get("/api/shares/" + token2).status()).isEqualTo(404);
    }
}
