package com.noahbom.user;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "users")
public class User {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 254)
    private String email;

    @Column(nullable = false, length = 100)
    private String passwordHash;

    @Column(nullable = false, length = 20)
    private String nickname;

    /** 사용성 실험(조작 기록) 참여 동의. 선택 사항. */
    @Column(nullable = false)
    private boolean researchConsent;

    @Column(nullable = false)
    private Instant termsAgreedAt;

    @Column(nullable = false)
    private Instant createdAt;

    private Instant lastLoginAt;

    private Instant passwordChangedAt;

    protected User() {}

    public User(String email, String passwordHash, String nickname, boolean researchConsent, Instant now) {
        this.email = email;
        this.passwordHash = passwordHash;
        this.nickname = nickname;
        this.researchConsent = researchConsent;
        this.termsAgreedAt = now;
        this.createdAt = now;
        this.passwordChangedAt = now;
    }

    public Long getId() { return id; }
    public String getEmail() { return email; }
    public String getPasswordHash() { return passwordHash; }
    public String getNickname() { return nickname; }
    public boolean isResearchConsent() { return researchConsent; }
    public Instant getTermsAgreedAt() { return termsAgreedAt; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getLastLoginAt() { return lastLoginAt; }
    public Instant getPasswordChangedAt() { return passwordChangedAt; }

    public void setNickname(String nickname) { this.nickname = nickname; }
    public void setResearchConsent(boolean researchConsent) { this.researchConsent = researchConsent; }
    public void setLastLoginAt(Instant at) { this.lastLoginAt = at; }

    public void changePassword(String hash, Instant now) {
        this.passwordHash = hash;
        this.passwordChangedAt = now;
    }
}
