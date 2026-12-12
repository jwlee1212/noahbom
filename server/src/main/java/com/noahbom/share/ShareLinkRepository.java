package com.noahbom.share;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface ShareLinkRepository extends JpaRepository<ShareLink, Long> {
    Optional<ShareLink> findByToken(String token);

    List<ShareLink> findByRoomIdAndRevokedAtIsNullOrderByCreatedAtDesc(Long roomId);

    List<ShareLink> findByOwnerIdOrderByCreatedAtDesc(Long ownerId);

    long countByRoomIdAndRevokedAtIsNull(Long roomId);

    long countByOwnerIdAndRevokedAtIsNull(Long ownerId);

    @Modifying
    @Query("delete from ShareLink s where s.roomId = :roomId")
    int deleteByRoomId(Long roomId);

    @Modifying
    @Query("delete from ShareLink s where s.ownerId = :ownerId")
    int deleteByOwnerId(Long ownerId);
}
