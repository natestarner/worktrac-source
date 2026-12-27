package com.worktrac.backend.workoutsession;

import com.worktrac.backend.person.Person;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

// Named WorkoutSession (not Session) to avoid clashing with jakarta.servlet.http.HttpSession.
@Entity
@Table(name = "workout_sessions")
public class WorkoutSession {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "person_id", nullable = false)
    private Person person;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "started_at", nullable = false)
    private Instant startedAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "ended_at")
    private Instant endedAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "last_activity_at", nullable = false)
    private Instant lastActivityAt;

    @Column(nullable = false)
    private boolean manual = false;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    // Set only when a CSV/Excel import created this row (V54/V55). Null for everything logged in
    // the app, which is the honest answer rather than "unknown": the column exists so an import
    // can be undone and so imported data stays identifiable. Set once at creation by
    // csvimport/CsvImportService and never changed afterwards.
    @Column(name = "import_batch_id")
    private Long importBatchId;

    // The routine this workout was done from, for History's routine line (V135). Null for a workout
    // done without one. Stamped when the first set of a routine run lands here and never changed
    // after (a workout holding two routines names the first), so renaming or deleting the routine
    // later leaves History as it was done.
    @Column(name = "routine_name", length = 200)
    private String routineName;

    // The IANA time zone of the device that recorded it, when it started (V205). No setter: where a workout
    // was done doesn't change when its times are corrected or somebody logs into it from elsewhere. Null
    // means nobody said, never UTC.
    @Column(name = "time_zone", length = 64, updatable = false)
    private String timeZone;

    protected WorkoutSession() {
    }

    /** {@code timeZone} as the device sent it: one we don't know is left out ({@link WorkoutTimeZone}). */
    public WorkoutSession(Person person, Instant startedAt, boolean manual, String timeZone) {
        this.person = person;
        this.startedAt = startedAt;
        this.lastActivityAt = startedAt;
        this.manual = manual;
        this.timeZone = WorkoutTimeZone.known(timeZone);
    }

    @PrePersist
    void prePersist() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    public Long getImportBatchId() {
        return importBatchId;
    }

    public void setImportBatchId(Long importBatchId) {
        this.importBatchId = importBatchId;
    }

    public Long getId() {
        return id;
    }

    public Person getPerson() {
        return person;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public void setStartedAt(Instant startedAt) {
        this.startedAt = startedAt;
    }

    public Instant getEndedAt() {
        return endedAt;
    }

    public void setEndedAt(Instant endedAt) {
        this.endedAt = endedAt;
    }

    public boolean isLive() {
        return endedAt == null;
    }

    public Instant getLastActivityAt() {
        return lastActivityAt;
    }

    public void setLastActivityAt(Instant lastActivityAt) {
        this.lastActivityAt = lastActivityAt;
    }

    public boolean isManual() {
        return manual;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public String getTimeZone() {
        return timeZone;
    }

    public String getRoutineName() {
        return routineName;
    }

    /** Names this workout's routine, unless it already has one: the first routine done in it wins. */
    public void nameRoutineIfUnnamed(String name) {
        if (routineName == null && name != null && !name.isBlank()) {
            routineName = name;
        }
    }
}
