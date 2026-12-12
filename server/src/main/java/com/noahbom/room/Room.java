package com.noahbom.room;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Lob;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.time.Instant;

/**
 * 사용자의 방 하나. data는 앱이 만든 방·세션 스냅샷(JSON)을 그대로 저장한다.
 * 판정은 브라우저 엔진이 하므로 서버는 내용을 해석하지 않는다(기획서 6-1).
 */
@Entity
@Table(name = "rooms", indexes = @Index(name = "idx_rooms_owner", columnList = "ownerId"))
public class Room {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private Long ownerId;

    @Column(nullable = false, length = 40)
    private String name;

    @Lob
    @Column(nullable = false)
    private String data;

    /** 목록 화면의 작은 평면도와 불편 개수(앱이 계산해서 보냄). */
    @Lob
    private String preview;

    @Version
    private Long version;

    @Column(nullable = false)
    private Instant createdAt;

    @Column(nullable = false)
    private Instant updatedAt;

    protected Room() {}

    public Room(Long ownerId, String name, String data, String preview, Instant now) {
        this.ownerId = ownerId;
        this.name = name;
        this.data = data;
        this.preview = preview;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public Long getId() { return id; }
    public Long getOwnerId() { return ownerId; }
    public String getName() { return name; }
    public String getData() { return data; }
    public String getPreview() { return preview; }
    public Long getVersion() { return version; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void rename(String name, Instant now) {
        this.name = name;
        this.updatedAt = now;
    }

    public void update(String data, String preview, Instant now) {
        this.data = data;
        if (preview != null) this.preview = preview;
        this.updatedAt = now;
    }
}
