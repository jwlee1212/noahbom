package com.noahbom.user;

import java.time.Instant;

/** 앱에 내려주는 사용자 정보. 비밀번호 해시 등은 절대 넣지 않는다. */
public record UserDto(Long id, String email, String nickname, boolean researchConsent, Instant createdAt) {
    public static UserDto of(User u) {
        return new UserDto(u.getId(), u.getEmail(), u.getNickname(), u.isResearchConsent(), u.getCreatedAt());
    }
}
