package com.noahbom.common;

import java.util.Map;

/** 모든 오류 응답의 모양: { code, message, fields?, extra? } */
public record ApiError(String code, String message, Map<String, String> fields, Object extra) {
    public static ApiError of(String code, String message) {
        return new ApiError(code, message, null, null);
    }
}
