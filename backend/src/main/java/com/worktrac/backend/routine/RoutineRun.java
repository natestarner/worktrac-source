package com.worktrac.backend.routine;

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
 * One time a person ran one of their routines (V133). Opened by the server the first time it sees a
 * set carrying the run's key -- the device names the run when the routine starts -- and ended by an
 * ordinary queued write. See {@link RoutineRunService}.
 *
 * <p>{@code routineId} is a soft reference (no foreign key) and {@code routineName} is the name the
 * routine had when the run started: a run is history and outlives renames and deletes.
 */
@Entity
@Table(name = "routine_runs")
public class RoutineRun {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    // Who started the run. A plain id rather than a Person: nothing here needs the person loaded, and
    // every finder scopes by it.
    @Column(name = "person_id", nullable = false, updatable = false)
    private Long personId;

    @Column(name = "client_key", nullable = false, length = 64, updatable = false)
    private String clientKey;

    // Changed in one place only, when a program's copy is deleted (RoutineRunRepository.handBack).
    @Column(name = "routine_id", updatable = false)
    private Long routineId;

    @Column(name = "routine_name", nullable = false, length = 200, updatable = false)
    private String routineName;

    // Shared by the runs of people who started a family routine together (phase 2b, V141): each person
    // keeps their own run, and this is what records who took part. Null for a run started alone.
    @Column(name = "group_key", length = 64, updatable = false)
    private String groupKey;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "started_at", nullable = false, updatable = false)
    private Instant startedAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "ended_at")
    private Instant endedAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    // The workout this run belongs to (phase 5, V144): every set saved into the run goes there, so a
    // review saved days later never lands in that day's workout. A soft reference, set once -- by
    // the timed start, or by the run's first set -- and never moved.
    @Column(name = "workout_session_id")
    private Long workoutSessionId;

    // What the routine held for this person when they started it (V185, V187), shared with every other run
    // started from the same version. Null for a run from before it, or of a routine already gone.
    @Column(name = "plan_id", updatable = false)
    private Long planId;

    // The program it was done in and its week, counting every time around (V235). As they were when it opened, and a
    // soft reference, like the routine's. Null for a routine done on its own.
    @Column(name = "program_id", updatable = false)
    private Long programId;

    @Column(name = "program_name", length = 200, updatable = false)
    private String programName;

    @Column(name = "program_week", updatable = false)
    private Integer programWeek;

    protected RoutineRun() {
    }

    public RoutineRun(Long personId, String clientKey, Long routineId, String routineName, Instant startedAt,
                      String groupKey, Long planId, RoutineRunRepository.ProgramOfRun program,
                      Integer programWeek) {
        this.personId = personId;
        this.clientKey = clientKey;
        this.routineId = routineId;
        this.routineName = routineName;
        this.startedAt = startedAt;
        this.groupKey = groupKey;
        this.planId = planId;
        if (program != null) {
            this.programId = program.getProgramId();
            this.programName = program.getProgramName();
            this.programWeek = programWeek;
        }
    }

    @PrePersist
    void prePersist() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    public Long getId() {
        return id;
    }

    public Long getPersonId() {
        return personId;
    }

    public String getClientKey() {
        return clientKey;
    }

    public Long getRoutineId() {
        return routineId;
    }

    public String getRoutineName() {
        return routineName;
    }

    public String getGroupKey() {
        return groupKey;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public Instant getEndedAt() {
        return endedAt;
    }

    public Long getWorkoutSessionId() {
        return workoutSessionId;
    }

    /** Ties the run to its workout, the first time only. */
    public void belongToWorkout(Long sessionId) {
        if (workoutSessionId == null) {
            workoutSessionId = sessionId;
        }
    }

    /** The first end wins: a replayed or repeated end never moves it. */
    public void endAt(Instant at) {
        if (endedAt == null) {
            endedAt = at;
        }
    }
}
