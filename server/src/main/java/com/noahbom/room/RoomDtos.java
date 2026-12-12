package com.noahbom.room;

import com.fasterxml.jackson.annotation.JsonRawValue;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;

public final class RoomDtos {
    private RoomDtos() {}

    public record RoomSummary(Long id, String name, @JsonRawValue String preview, Long version, Instant createdAt, Instant updatedAt) {
        static RoomSummary of(Room r) {
            return new RoomSummary(r.getId(), r.getName(), r.getPreview(), r.getVersion(), r.getCreatedAt(), r.getUpdatedAt());
        }
    }

    public record RoomDetail(Long id, String name, @JsonRawValue String data, @JsonRawValue String preview, Long version,
                             Instant createdAt, Instant updatedAt) {
        static RoomDetail of(Room r) {
            return new RoomDetail(r.getId(), r.getName(), r.getData(), r.getPreview(), r.getVersion(), r.getCreatedAt(), r.getUpdatedAt());
        }
    }

    public record CreateRoomRequest(
            @NotBlank(message = "방 이름을 입력해 주세요") @Size(max = 40, message = "방 이름은 40자까지 쓸 수 있어요") String name,
            @NotNull(message = "방 내용이 비어 있어요") JsonNode data,
            JsonNode preview) {}

    public record UpdateRoomRequest(
            @Size(max = 40, message = "방 이름은 40자까지 쓸 수 있어요") String name,
            @NotNull(message = "방 내용이 비어 있어요") JsonNode data,
            JsonNode preview,
            @NotNull(message = "버전이 없어요") Long version) {}

    public record RenameRequest(
            @NotBlank(message = "방 이름을 입력해 주세요") @Size(max = 40, message = "방 이름은 40자까지 쓸 수 있어요") String name) {}
}
