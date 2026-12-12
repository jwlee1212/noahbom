package com.noahbom.event;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import java.time.Instant;

/** 사용성 실험(기획서 9절) 조작 기록. 동의한 경우에만 남기고 이메일과 묶지 않는다. */
@Entity
@Table(name = "event_logs", indexes = {
        @Index(name = "idx_event_user", columnList = "userId"),
        @Index(name = "idx_event_session", columnList = "sessionId")})
public class EventLog {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Long userId;

    @Column(length = 64)
    private String anonId;

    @Column(length = 64)
    private String sessionId;

    @Column(nullable = false, length = 40)
    private String type;

    @Column(length = 1000)
    private String data;

    /** 앱에서 일어난 시각. */
    private Instant at;

    @Column(nullable = false)
    private Instant createdAt;

    protected EventLog() {}

    public EventLog(Long userId, String anonId, String sessionId, String type, String data, Instant at, Instant createdAt) {
        this.userId = userId;
        this.anonId = anonId;
        this.sessionId = sessionId;
        this.type = type;
        this.data = data;
        this.at = at;
        this.createdAt = createdAt;
    }

    public Long getUserId() { return userId; }
    public String getType() { return type; }
    public String getData() { return data; }
}
