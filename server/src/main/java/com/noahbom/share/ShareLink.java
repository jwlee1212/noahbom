package com.noahbom.share;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Lob;
import jakarta.persistence.Table;
import java.time.Instant;

/** 읽기 전용 공유 링크. 만든 순간의 사본(snapshot)을 저장하므로 뒤에 편집해도 링크 내용은 바뀌지 않는다. */
@Entity
@Table(name = "share_links", indexes = {
        @Index(name = "idx_share_room", columnList = "roomId"),
        @Index(name = "idx_share_owner", columnList = "ownerId")})
public class ShareLink {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private Long roomId;

    @Column(nullable = false)
    private Long ownerId;

    @Column(nullable = false, unique = true, length = 32)
    private String token;

    @Column(nullable = false, length = 60)
    private String title;

    @Lob
    @Column(nullable = false)
    private String snapshot;

    @Column(nullable = false)
    private Instant createdAt;

    private Instant revokedAt;

    protected ShareLink() {}

    public ShareLink(Long roomId, Long ownerId, String token, String title, String snapshot, Instant now) {
        this.roomId = roomId;
        this.ownerId = ownerId;
        this.token = token;
        this.title = title;
        this.snapshot = snapshot;
        this.createdAt = now;
    }

    public Long getRoomId() { return roomId; }
    public Long getOwnerId() { return ownerId; }
    public String getToken() { return token; }
    public String getTitle() { return title; }
    public String getSnapshot() { return snapshot; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getRevokedAt() { return revokedAt; }

    public boolean active() { return revokedAt == null; }

    public void revoke(Instant now) { this.revokedAt = now; }
}
