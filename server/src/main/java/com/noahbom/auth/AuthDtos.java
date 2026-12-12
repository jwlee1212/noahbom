package com.noahbom.auth;

import com.noahbom.user.UserDto;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public final class AuthDtos {
    private AuthDtos() {}

    static final String EMAIL_RE = "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$";
    /** 한글·영문·숫자, 띄어쓰기와 _ . - */
    public static final String NICKNAME_RE = "^[\\p{L}\\p{N}][\\p{L}\\p{N} _.\\-]*$";

    public record SignupRequest(
            @NotBlank(message = "이메일을 입력해 주세요")
            @Size(max = 254, message = "이메일이 너무 길어요")
            @Pattern(regexp = EMAIL_RE, message = "이메일 형식을 확인해 주세요") String email,
            @NotBlank(message = "비밀번호를 입력해 주세요") String password,
            @NotBlank(message = "닉네임을 입력해 주세요")
            @Size(min = 2, max = 12, message = "닉네임은 2~12자로 정해 주세요")
            @Pattern(regexp = NICKNAME_RE, message = "닉네임에는 한글·영문·숫자만 쓸 수 있어요") String nickname,
            @AssertTrue(message = "이용약관에 동의해 주세요") boolean agreeTerms,
            @AssertTrue(message = "개인정보 수집·이용에 동의해 주세요") boolean agreePrivacy,
            boolean researchConsent) {}

    public record LoginRequest(
            @NotBlank(message = "이메일을 입력해 주세요") String email,
            @NotBlank(message = "비밀번호를 입력해 주세요") String password,
            boolean remember) {}

    public record ForgotRequest(@NotBlank(message = "이메일을 입력해 주세요") String email) {}

    public record ResetRequest(
            @NotBlank(message = "링크가 올바르지 않아요") String token,
            @NotBlank(message = "새 비밀번호를 입력해 주세요") String password) {}

    public record MeResponse(UserDto user) {}

    public record MessageResponse(String message) {}

    public record ValidResponse(boolean valid) {}
}
