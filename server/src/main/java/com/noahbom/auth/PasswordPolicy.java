package com.noahbom.auth;

import com.noahbom.common.ApiException;
import java.util.Map;
import org.springframework.http.HttpStatus;

/** 비밀번호 규칙: 8~64자, 영문과 숫자를 모두 포함, 공백 없음. 앱도 같은 규칙으로 미리 알려준다. */
public final class PasswordPolicy {
    public static final int MIN = 8;
    public static final int MAX = 64;

    private PasswordPolicy() {}

    /** 규칙에 어긋나면 이유 문장, 맞으면 null. */
    public static String problem(String pw) {
        if (pw == null || pw.isEmpty()) return "비밀번호를 입력해 주세요";
        if (pw.length() < MIN) return "비밀번호는 8자 이상으로 정해 주세요";
        if (pw.length() > MAX) return "비밀번호는 64자까지 쓸 수 있어요";
        if (pw.chars().anyMatch(Character::isWhitespace)) return "비밀번호에는 띄어쓰기를 넣을 수 없어요";
        boolean letter = pw.chars().anyMatch(c -> (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'));
        boolean digit = pw.chars().anyMatch(c -> c >= '0' && c <= '9');
        if (!letter || !digit) return "영문과 숫자를 섞어 주세요";
        return null;
    }

    public static void require(String pw, String field) {
        String p = problem(pw);
        if (p != null) throw new ApiException(HttpStatus.BAD_REQUEST, "WEAK_PASSWORD", p, Map.of("field", field));
    }
}
