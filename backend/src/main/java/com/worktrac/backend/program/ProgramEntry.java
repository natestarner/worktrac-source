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
 */
@Entity
@Table(name = "program_entries")
public class ProgramEntry {

    static final String DONE = "DONE";
    static final String SKIPPED = "SKIPPED";
    static final String UNDONE = "UNDONE";
    static final String GO_TO = "GO_TO";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "program_person_id", nullable = false, updatable = false)
    private Long programPersonId;

    @Column(name = "client_key", nullable = false, updatable = false, length = 64)
    private String clientKey;

    @Column(name = "kind", nullable = false, updatable = false, length = 10)
    private String kind;

    @Column(name = "lap", nullable = false, updatable = false)
    private int lap;

    @Column(name = "week", updatable = false)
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
