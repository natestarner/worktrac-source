package com.worktrac.backend.routinegroup;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Duration;
import java.time.Instant;
import java.util.Objects;

/**
 * One person a group knows about (V149): invited at Start, following on their own phone, or both.
 * The unique (group, person) is the invite's dedupe.
 */
@Entity
@Table(name = "routine_group_members")
public class RoutineGroupMember {

    /** Following the starter's clock. */
    public static final String FOLLOWING = "following";
    /** Took over on their own phone ("Continue on your own"): still in the routine, off the group's clock. */
    public static final String OWN = "own";
    /** Left the routine on their phone. */
    public static final String LEFT = "left";
    /** How stale {@code lastSeenAt} may get while nothing else about the phone changes ({@link #checkIn}). */
    static final Duration SEEN_EVERY = Duration.ofSeconds(2);

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "group_id", nullable = false, updatable = false)
    private Long groupId;

    @Column(name = "person_id", nullable = false, updatable = false)
    private Long personId;

    @Column(name = "user_id")
    private Long userId;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "invited_at")
    private Instant invitedAt;

    @Column(name = "invite_channel", length = 16)
    private String inviteChannel;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "joined_at")
    private Instant joinedAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "last_seen_at")
    private Instant lastSeenAt;

    @Column(name = "seg")
    private Integer seg;

    @Column(name = "follow_state", length = 16)
    private String followState;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "left_at")
    private Instant leftAt;

    /** Reached the routine's end on their own (V151); only ever set together with {@link #LEFT}. */
    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "finished_at")
    private Instant finishedAt;

    protected RoutineGroupMember() {
    }

    RoutineGroupMember(Long groupId, Long personId) {
        this.groupId = groupId;
        this.personId = personId;
    }

    void invited(Instant at, String channel) {
        this.invitedAt = at;
        this.inviteChannel = channel;
    }

    /**
     * A check-in from the person's own phone: where it is, whether it still follows, and, once it has
     * left, whether it got to the end on its own ({@code finished}; an older build never says, which
     * reads as "left").
     */
    void checkIn(Long userId, Integer seg, String state, boolean finished, Instant now) {
        this.userId = userId;
        if (joinedAt == null) {
            joinedAt = now;
        }
        String clean = FOLLOWING.equals(state) || OWN.equals(state) || LEFT.equals(state) ? state : FOLLOWING;
        // A phone following checks in every second; "last seen" only needs to be as fresh as it was
        // when that was every two (the starter's "Not connected" waits 10s). Anything that moved is
        // written at once, and an unchanged row is no UPDATE at all.
        boolean moved = !Objects.equals(this.followState, clean) || (seg != null && !seg.equals(this.seg));
        if (moved || lastSeenAt == null || !now.isBefore(lastSeenAt.plus(SEEN_EVERY))) {
            this.lastSeenAt = now;
        }
        if (seg != null) {
            this.seg = seg;
        }
        if (LEFT.equals(clean)) {
            if (leftAt == null) {
                leftAt = now;
            }
            if (finished && finishedAt == null) {
                finishedAt = now;
            }
        } else {
            // Rejoining before saving picks the routine up again.
            leftAt = null;
            finishedAt = null;
        }
        this.followState = clean;
    }

    public Long getId() {
        return id;
    }

    public Long getGroupId() {
        return groupId;
    }

    public Long getPersonId() {
        return personId;
    }

    public Long getUserId() {
        return userId;
    }

    public Instant getInvitedAt() {
        return invitedAt;
    }

    public String getInviteChannel() {
        return inviteChannel;
    }

    public Instant getJoinedAt() {
        return joinedAt;
    }

    public Instant getLastSeenAt() {
        return lastSeenAt;
    }

    public Integer getSeg() {
        return seg;
    }

    public Instant getFinishedAt() {
        return finishedAt;
    }

    public String getFollowState() {
        return followState;
    }

    public Instant getLeftAt() {
        return leftAt;
    }
}
