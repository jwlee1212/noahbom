package com.noahbom.share;

import com.noahbom.common.ApiException;
import com.noahbom.common.Tokens;
import com.noahbom.config.NoahbomProperties;
import com.noahbom.room.Room;
import com.noahbom.share.ShareDtos.CreateShareRequest;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ShareService {
    private final ShareLinkRepository links;
    private final NoahbomProperties props;
    private final Clock clock = Clock.systemUTC();

    public ShareService(ShareLinkRepository links, NoahbomProperties props) {
        this.links = links;
        this.props = props;
    }

    @Transactional(readOnly = true)
    public List<ShareLink> active(Long roomId) {
        return links.findByRoomIdAndRevokedAtIsNullOrderByCreatedAtDesc(roomId);
    }

    @Transactional
    public ShareLink create(Room room, CreateShareRequest req) {
        if (links.countByRoomIdAndRevokedAtIsNull(room.getId()) >= props.limits().sharesPerRoom()) {
            throw new ApiException(HttpStatus.CONFLICT, "SHARE_LIMIT", "공유 링크가 너무 많아요. 안 쓰는 링크를 꺼 주세요");
        }
        if (!req.snapshot().isObject()) throw ApiException.badRequest("INVALID_INPUT", "공유할 내용을 읽을 수 없어요");
        String snapshot = req.snapshot().toString();
        if (snapshot.getBytes(StandardCharsets.UTF_8).length > props.limits().roomBytes()) {
            throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "ROOM_TOO_LARGE", "공유할 내용이 너무 커요");
        }
        String title = req.title() == null || req.title().isBlank() ? room.getName() : req.title().trim();
        return links.save(new ShareLink(room.getId(), room.getOwnerId(), Tokens.random(16), title, snapshot, clock.instant()));
    }

    @Transactional
    public void revoke(Long roomId, String token) {
        ShareLink s = links.findByToken(token).filter(l -> l.getRoomId().equals(roomId) && l.active())
                .orElseThrow(() -> ApiException.notFound("공유 링크를 찾을 수 없어요"));
        s.revoke(clock.instant());
    }

    @Transactional(readOnly = true)
    public ShareLink open(String token) {
        return links.findByToken(token).filter(ShareLink::active)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "SHARE_NOT_FOUND", "이 링크는 더 이상 열 수 없어요"));
    }

    @Transactional
    public void deleteForRoom(Long roomId) {
        links.deleteByRoomId(roomId);
    }
}
