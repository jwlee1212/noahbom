package com.noahbom.share;

import com.fasterxml.jackson.annotation.JsonRawValue;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;

public final class ShareDtos {
    private ShareDtos() {}

    public record CreateShareRequest(
            @Size(max = 60, message = "제목은 60자까지 쓸 수 있어요") String title,
            @NotNull(message = "공유할 내용이 없어요") JsonNode snapshot) {}

    public record ShareDto(String token, String title, Instant createdAt) {
        static ShareDto of(ShareLink s) {
            return new ShareDto(s.getToken(), s.getTitle(), s.getCreatedAt());
        }
    }

    /** 공유 화면용. 만든 사람의 이메일·닉네임은 넣지 않는다. */
    public record PublicShare(String title, @JsonRawValue String snapshot, Instant createdAt) {
        static PublicShare of(ShareLink s) {
            return new PublicShare(s.getTitle(), s.getSnapshot(), s.getCreatedAt());
        }
    }
}
