package com.noahbom.room;

import com.fasterxml.jackson.databind.JsonNode;
import com.noahbom.common.ApiException;
import com.noahbom.config.NoahbomProperties;
import com.noahbom.room.RoomDtos.CreateRoomRequest;
import com.noahbom.room.RoomDtos.RoomDetail;
import com.noahbom.room.RoomDtos.UpdateRoomRequest;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class RoomService {
    private final RoomRepository rooms;
    private final NoahbomProperties props;
    private final Clock clock = Clock.systemUTC();

    public RoomService(RoomRepository rooms, NoahbomProperties props) {
        this.rooms = rooms;
        this.props = props;
    }

    @Transactional(readOnly = true)
    public List<Room> list(Long ownerId) {
        return rooms.findByOwnerIdOrderByUpdatedAtDesc(ownerId);
    }

    /** 남의 방은 있는지조차 알려주지 않는다(404). */
    @Transactional(readOnly = true)
    public Room get(Long ownerId, Long id) {
        return rooms.findByIdAndOwnerId(id, ownerId).orElseThrow(() -> ApiException.notFound("방을 찾을 수 없어요"));
    }

    @Transactional
    public Room create(Long ownerId, CreateRoomRequest req) {
        checkLimit(ownerId);
        return rooms.saveAndFlush(new Room(ownerId, req.name().trim(), json(req.data(), true), json(req.preview(), false), clock.instant()));
    }

    @Transactional
    public Room update(Long ownerId, Long id, UpdateRoomRequest req) {
        Room r = get(ownerId, id);
        if (!r.getVersion().equals(req.version())) {
            throw new ApiException(HttpStatus.CONFLICT, "VERSION_CONFLICT", "다른 곳에서 먼저 바뀌었어요", RoomDetail.of(r));
        }
        if (req.name() != null && !req.name().isBlank()) r.rename(req.name().trim(), clock.instant());
        r.update(json(req.data(), true), json(req.preview(), false), clock.instant());
        return rooms.saveAndFlush(r);
    }

    @Transactional
    public Room rename(Long ownerId, Long id, String name) {
        Room r = get(ownerId, id);
        r.rename(name.trim(), clock.instant());
        return rooms.saveAndFlush(r);
    }

    @Transactional
    public Room duplicate(Long ownerId, Long id) {
        Room r = get(ownerId, id);
        checkLimit(ownerId);
        String name = r.getName().length() > 36 ? r.getName().substring(0, 36) : r.getName();
        return rooms.saveAndFlush(new Room(ownerId, name + " 사본", r.getData(), r.getPreview(), clock.instant()));
    }

    @Transactional
    public void delete(Long ownerId, Long id) {
        rooms.delete(get(ownerId, id));
    }

    private void checkLimit(Long ownerId) {
        if (rooms.countByOwnerId(ownerId) >= props.limits().roomsPerUser()) {
            throw new ApiException(HttpStatus.CONFLICT, "ROOM_LIMIT",
                    "방은 " + props.limits().roomsPerUser() + "개까지 만들 수 있어요. 안 쓰는 방을 지워 주세요");
        }
    }

    private String json(JsonNode node, boolean required) {
        if (node == null || node.isNull()) {
            if (required) throw ApiException.badRequest("INVALID_INPUT", "방 내용이 비어 있어요");
            return null;
        }
        if (!node.isObject()) throw ApiException.badRequest("INVALID_INPUT", "방 내용을 읽을 수 없어요");
        String s = node.toString();
        if (s.getBytes(StandardCharsets.UTF_8).length > props.limits().roomBytes()) {
            throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "ROOM_TOO_LARGE", "방 내용이 너무 커요. 저장본을 몇 개 지워 주세요");
        }
        return s;
    }
}
