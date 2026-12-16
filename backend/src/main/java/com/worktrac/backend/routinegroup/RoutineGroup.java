package com.worktrac.backend.routinegroup;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

/**
 * A family routine being played on one phone and followed on others (phase 6, V149). The starter's
 * phone owns it: only the login that created it may publish to it. Everything about the run itself
 * is in {@link #getState()}, which the server stores as the starter sent it.
 */
@Entity
@Table(name = "routine_groups")
public class RoutineGroup {

    public static final String PLAYING = "playing";
    public static final String REVIEW = "review";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "account_id", nullable = false, updatable = false)
    private Long accountId;

    @Column(name = "group_key", nullable = false, updatable = false, length = 64)
    private String groupKey;

    @Column(name = "routine_id", updatable = false)
    private Long routineId;

    @Column(name = "routine_name", nullable = false, length = 200)
    private String routineName;

    @Column(name = "starter_user_id", nullable = false, updatable = false)
    private Long starterUserId;

    @Column(name = "starter_name", length = 100)
    private String starterName;

    @Column(name = "state", nullable = false)
    private String state;

    @Column(name = "state_version", nullable = false)
    private long stateVersion;

    @Column(name = "status", nullable = false, length = 16)
    private String status;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "started_at", nullable = false, updatable = false)
    private Instant startedAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "starter_seen_at", nullable = false)
    private Instant starterSeenAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "ended_at")
    private Instant endedAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected RoutineGroup() {
    }

    public RoutineGroup(Long accountId, String groupKey, Long routineId, String routineName, Long starterUserId,
                        String starterName, Instant now) {
        this.accountId = accountId;
        this.groupKey = groupKey;
        this.routineId = routineId;
        this.routineName = routineName;
        this.starterUserId = starterUserId;
        this.starterName = starterName;
        this.state = "{}";
        this.stateVersion = -1;
        this.status = PLAYING;
        this.startedAt = now;
        this.updatedAt = now;
        this.starterSeenAt = now;
    }

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = updatedAt;
        }
    }

    /**
     * Takes the starter's run when it is newer than the one stored (a slow request overtaken by a
     * later one must not wind the group back). Returns whether it was taken.
     */
    boolean publish(String state, long version, String status, Instant now) {
        starterSeenAt = now;
        if (version <= stateVersion) {
            return false;
        }
        this.state = state;
        this.stateVersion = version;
        this.status = REVIEW.equals(status) ? REVIEW : PLAYING;
        this.updatedAt = now;
        if (REVIEW.equals(this.status) && endedAt == null) {
            endedAt = now;
        }
        return true;
    }

    public boolean isEnded() {
        return endedAt != null;
    }

    public Long getId() {
        return id;
    }

    public Long getAccountId() {
        return accountId;
    }

    public String getGroupKey() {
        return groupKey;
    }

    public Long getRoutineId() {
        return routineId;
    }

    public String getRoutineName() {
        return routineName;
    }

    public Long getStarterUserId() {
        return starterUserId;
    }

    public String getStarterName() {
        return starterName;
    }

    public String getState() {
        return state;
    }

    public long getStateVersion() {
        return stateVersion;
    }

    public String getStatus() {
        return status;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public Instant getStarterSeenAt() {
        return starterSeenAt;
    }

    public Instant getEndedAt() {
        return endedAt;
    }
}
