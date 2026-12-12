package com.noahbom.common;

import org.springframework.http.HttpStatus;

/** 화면에 그대로 보여줄 수 있는 문장(해요체)을 가진 오류. */
public class ApiException extends RuntimeException {
    private final HttpStatus status;
    private final String code;
    private final transient Object extra;

    public ApiException(HttpStatus status, String code, String message) {
        this(status, code, message, null);
    }

    public ApiException(HttpStatus status, String code, String message, Object extra) {
        super(message);
        this.status = status;
        this.code = code;
        this.extra = extra;
    }

    public HttpStatus status() { return status; }
    public String code() { return code; }
    public Object extra() { return extra; }

    /** message 예: "방을 찾을 수 없어요" */
    public static ApiException notFound(String message) {
        return new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", message);
    }

    public static ApiException badRequest(String code, String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, code, message);
    }
}
