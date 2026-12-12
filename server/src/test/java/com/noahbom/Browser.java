package com.noahbom;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

/** 쿠키(세션·XSRF-TOKEN)를 기억하고 CSRF 헤더를 붙이는, 브라우저 한 대 흉내. */
class Browser {
    record Res(int status, JsonNode body, List<String> setCookies) {
        String text(String field) {
            JsonNode n = body.path(field);
            return n.isMissingNode() || n.isNull() ? null : n.asText();
        }
    }

    private final MockMvc mvc;
    private final ObjectMapper om;
    final Map<String, String> cookies = new LinkedHashMap<>();
    boolean sendCsrf = true;

    Browser(MockMvc mvc, ObjectMapper om) {
        this.mvc = mvc;
        this.om = om;
    }

    Res get(String url) { return call(MockMvcRequestBuilders.get(url), null); }
    Res post(String url, Object body) { return call(MockMvcRequestBuilders.post(url), body); }
    Res put(String url, Object body) { return call(MockMvcRequestBuilders.put(url), body); }
    Res patch(String url, Object body) { return call(MockMvcRequestBuilders.patch(url), body); }
    Res delete(String url, Object body) { return call(MockMvcRequestBuilders.delete(url), body); }

    /** 처음 방문: XSRF-TOKEN 쿠키를 받는다. */
    Browser open() {
        get("/api/auth/me");
        return this;
    }

    Res call(MockHttpServletRequestBuilder b, Object body) {
        try {
            for (var c : cookies.entrySet()) b.cookie(new Cookie(c.getKey(), c.getValue()));
            if (sendCsrf && cookies.containsKey("XSRF-TOKEN")) b.header("X-XSRF-TOKEN", cookies.get("XSRF-TOKEN"));
            if (body != null) b.contentType(MediaType.APPLICATION_JSON).content(om.writeValueAsString(body));
            MvcResult r = mvc.perform(b).andReturn();
            MockHttpServletResponse res = r.getResponse();
            List<String> sets = res.getHeaders("Set-Cookie");
            absorb(sets);
            for (Cookie c : res.getCookies()) {
                if (c.getMaxAge() == 0 || c.getValue() == null || c.getValue().isEmpty()) cookies.remove(c.getName());
                else cookies.put(c.getName(), c.getValue());
            }
            String text = res.getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
            JsonNode json = text.isBlank() ? om.createObjectNode() : om.readTree(text);
            return new Res(res.getStatus(), json, sets);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    private void absorb(List<String> headers) {
        for (String h : headers) {
            String[] parts = h.split(";");
            String[] nv = parts[0].split("=", 2);
            String name = nv[0].trim();
            String value = nv.length > 1 ? nv[1].trim() : "";
            boolean expired = value.isEmpty();
            for (int i = 1; i < parts.length; i++) {
                String p = parts[i].trim().toLowerCase();
                if (p.equals("max-age=0") || p.startsWith("expires=thu, 01 jan 1970")) expired = true;
            }
            if (expired) cookies.remove(name);
            else cookies.put(name, value);
        }
    }
}
