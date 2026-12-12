package com.noahbom.room;

import com.noahbom.auth.CurrentUser;
import com.noahbom.room.RoomDtos.CreateRoomRequest;
import com.noahbom.room.RoomDtos.RenameRequest;
import com.noahbom.room.RoomDtos.RoomDetail;
import com.noahbom.room.RoomDtos.RoomSummary;
import com.noahbom.room.RoomDtos.UpdateRoomRequest;
import com.noahbom.share.ShareService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/rooms")
public class RoomController {
    private final RoomService rooms;
    private final ShareService shares;
    private final CurrentUser currentUser;

    public RoomController(RoomService rooms, ShareService shares, CurrentUser currentUser) {
        this.rooms = rooms;
        this.shares = shares;
        this.currentUser = currentUser;
    }

    private Long me() {
        return currentUser.require().getId();
    }

    @GetMapping
    public List<RoomSummary> list() {
        return rooms.list(me()).stream().map(RoomSummary::of).toList();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public RoomDetail create(@Valid @RequestBody CreateRoomRequest req) {
        return RoomDetail.of(rooms.create(me(), req));
    }

    @GetMapping("/{id}")
    public RoomDetail get(@PathVariable Long id) {
        return RoomDetail.of(rooms.get(me(), id));
    }

    @PutMapping("/{id}")
    public RoomDetail update(@PathVariable Long id, @Valid @RequestBody UpdateRoomRequest req) {
        return RoomDetail.of(rooms.update(me(), id, req));
    }

    @PatchMapping("/{id}")
    public RoomDetail rename(@PathVariable Long id, @Valid @RequestBody RenameRequest req) {
        return RoomDetail.of(rooms.rename(me(), id, req.name()));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id) {
        Long owner = me();
        rooms.get(owner, id);
        shares.deleteForRoom(id);
        rooms.delete(owner, id);
    }

    @PostMapping("/{id}/duplicate")
    @ResponseStatus(HttpStatus.CREATED)
    public RoomDetail duplicate(@PathVariable Long id) {
        return RoomDetail.of(rooms.duplicate(me(), id));
    }
}
