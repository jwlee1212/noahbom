package com.noahbom;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
abstract class TestBase {
    static final String PASSWORD = "room1234";

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper om;

    Browser browser() {
        return new Browser(mvc, om).open();
    }

    static String email() {
        return "t-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
    }

    static Map<String, Object> signupBody(String email, String password) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("email", email);
        m.put("password", password);
        m.put("nickname", "테스트");
        m.put("agreeTerms", true);
        m.put("agreePrivacy", true);
        m.put("researchConsent", false);
        return m;
    }

    /** 가입해서 로그인된 브라우저. */
    Browser signedUp(String email) {
        Browser b = browser();
        Browser.Res r = b.post("/api/auth/signup", signupBody(email, PASSWORD));
        if (r.status() != 201) throw new AssertionError("가입 실패: " + r.body());
        return b;
    }

    Browser loggedIn(String email, String password) {
        Browser b = browser();
        Browser.Res r = b.post("/api/auth/login", Map.of("email", email, "password", password, "remember", false));
        if (r.status() != 200) throw new AssertionError("로그인 실패: " + r.body());
        return b;
    }

    static Map<String, Object> roomBody(String name) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("v", 1);
        data.put("phase", "edit");
        data.put("room", Map.of("width", 320, "depth", 300));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", name);
        m.put("data", data);
        m.put("preview", Map.of("issues", 1, "furniture", 3));
        return m;
    }

    /** 개발용 메일함에서 이 주소로 온 가장 최근 재설정 토큰. */
    String latestResetToken(Browser b, String email) {
        JsonNode mails = b.get("/api/dev/mails").body();
        for (JsonNode m : mails) {
            if (!m.path("to").asText().equals(email)) continue;
            Matcher mt = Pattern.compile("token=([A-Za-z0-9_-]+)").matcher(m.path("body").asText());
            if (mt.find()) return mt.group(1);
        }
        throw new AssertionError("메일이 없어요: " + email);
    }
}
