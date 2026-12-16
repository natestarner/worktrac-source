package com.worktrac.backend.push;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

/** A device the App Store app registered for pushes, for the login signed in on it (V150). */
@Entity
@Table(name = "push_devices")
public class PushDevice {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "token", nullable = false, updatable = false, length = 200)
    private String token;

    @Column(name = "platform", nullable = false, length = 16)
    private String platform;

    @Column(name = "app_id", length = 100)
    private String appId;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "last_seen_at", nullable = false)
    private Instant lastSeenAt;

    protected PushDevice() {
    }

    PushDevice(Long userId, String token, String platform, String appId, Instant now) {
        this.userId = userId;
        this.token = token;
        this.platform = platform;
        this.appId = appId;
        this.createdAt = now;
        this.lastSeenAt = now;
    }

    /** The same device registering again, perhaps for another login: the token goes with whoever is signed in. */
    void seen(Long userId, String platform, String appId, Instant now) {
        this.userId = userId;
        this.platform = platform;
        this.appId = appId;
        this.lastSeenAt = now;
    }

    public Long getId() {
        return id;
    }

    public Long getUserId() {
        return userId;
    }

    public String getToken() {
        return token;
    }

    public String getPlatform() {
        return platform;
    }

    public String getAppId() {
        return appId;
    }
}
