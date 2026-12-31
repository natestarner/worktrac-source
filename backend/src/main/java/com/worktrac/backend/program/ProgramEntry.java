package com.worktrac.backend.program;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

/**
 * One thing somebody did in a program (V219). Only ever added to, by {@link ProgramEntryRepository#addOnce};
 * the app reads them oldest first ({@code frontend/src/utils/programPlan.js}). Nothing here interprets them.
 *
 * <p>The one that changes is a jump to a week, when an edit gives that week another number
 * ({@link ProgramPlace#keep}).
 */
@Entity
@Table(name = "program_entries")
public class ProgramEntry {

    static final String DONE = "DONE";
    static final String SKIPPED = "SKIPPED";
    static final String UNDONE = "UNDONE";
    static final String GO_TO = "GO_TO";
    /** Carry on from this week, as GO_TO, and forget nothing. Only the server writes it ({@link #carryOnFrom}). */
    static final String CARRY_ON = "CARRY_ON";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "program_person_id", nullable = false, updatable = false)
    private Long programPersonId;

    @Column(name = "client_key", nullable = false, updatable = false, length = 64)
    private String clientKey;

    @Column(name = "kind", nullable = false, length = 10)
    private String kind;

    @Column(name = "lap", nullable = false)
    private int lap;

    @Column(name = "week")
    private Integer week;

    @Column(name = "program_workout_id", updatable = false)
    private Long programWorkoutId;

    @Column(name = "routine_name", updatable = false, length = 200)
    private String routineName;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "happened_at", nullable = false, updatable = false)
    private Instant happenedAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected ProgramEntry() {
    }

    boolean isJump() {
        return GO_TO.equals(kind) || CARRY_ON.equals(kind);
    }

    /** A jump, once the program's weeks have moved: from the same week under its new number, forgetting nothing more. */
    void carryOnFrom(int newLap, int newWeek) {
        kind = CARRY_ON;
        lap = newLap;
        week = newWeek;
    }

    public Long getProgramPersonId() {
        return programPersonId;
    }

    public String getClientKey() {
        return clientKey;
    }

    public String getKind() {
        return kind;
    }

    public int getLap() {
        return lap;
    }

    public Integer getWeek() {
        return week;
    }

    public Long getProgramWorkoutId() {
        return programWorkoutId;
    }

    public String getRoutineName() {
        return routineName;
    }

    public Instant getHappenedAt() {
        return happenedAt;
    }
}
