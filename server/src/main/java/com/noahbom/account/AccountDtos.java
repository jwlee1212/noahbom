package com.noahbom.account;

import com.noahbom.auth.AuthDtos;
import com.noahbom.user.UserDto;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public final class AccountDtos {
    private AccountDtos() {}

    public record Stats(long rooms, long shares, long events) {}

    public record AccountResponse(UserDto user, Stats stats) {}

    public record UpdateAccountRequest(
            @Size(min = 2, max = 12, message = "닉네임은 2~12자로 정해 주세요")
            @Pattern(regexp = AuthDtos.NICKNAME_RE, message = "닉네임에는 한글·영문·숫자만 쓸 수 있어요") String nickname,
            Boolean researchConsent) {}

    public record ChangePasswordRequest(
            @NotBlank(message = "지금 비밀번호를 입력해 주세요") String currentPassword,
            @NotBlank(message = "새 비밀번호를 입력해 주세요") String newPassword) {}

    public record WithdrawRequest(
            @NotBlank(message = "비밀번호를 입력해 주세요") String password,
            @AssertTrue(message = "모두 지워지는 것을 확인해 주세요") boolean confirm) {}
}
