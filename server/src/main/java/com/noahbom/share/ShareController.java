package com.noahbom.share;

import com.noahbom.auth.CurrentUser;
import com.noahbom.room.Room;
import com.noahbom.room.RoomService;
import com.noahbom.share.ShareDtos.CreateShareRequest;
import com.noahbom.share.ShareDtos.PublicShare;
import com.noahbom.share.ShareDtos.ShareDto;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ShareController {
    private final ShareService shares;
    private final RoomService rooms;
    private final CurrentUser currentUser;

    public ShareController(ShareService shares, RoomService rooms, CurrentUser currentUser) {
        this.shares = shares;
        this.rooms = rooms;
        this.currentUser = currentUser;
    }

    private Room myRoom(Long id) {
        return rooms.get(currentUser.require().getId(), id);
    }

    @GetMapping("/api/rooms/{id}/shares")
    public List<ShareDto> list(@PathVariable Long id) {
        return shares.active(myRoom(id).getId()).stream().map(ShareDto::of).toList();
    }

    @PostMapping("/api/rooms/{id}/shares")
    @ResponseStatus(HttpStatus.CREATED)
    public ShareDto create(@PathVariable Long id, @Valid @RequestBody CreateShareRequest req) {
        return ShareDto.of(shares.create(myRoom(id), req));
    }

    @DeleteMapping("/api/rooms/{id}/shares/{token}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(@PathVariable Long id, @PathVariable String token) {
        shares.revoke(myRoom(id).getId(), token);
    }

    /** 로그인 없이 보는 공유 화면. */
    @GetMapping("/api/shares/{token}")
    public ResponseEntity<PublicShare> open(@PathVariable String token) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(PublicShare.of(shares.open(token)));
    }
}
