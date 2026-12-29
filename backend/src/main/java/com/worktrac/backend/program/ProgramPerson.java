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
 * Somebody doing a program, or who did (V218). One row per person and program, kept when they stop, so
 * coming back carries on. Plain ids: the program cascades in the database, and {@code personId} is a soft
 * reference that {@code PersonRemovalService} clears.
 */
@Entity
@Table(name = "program_people")
public class ProgramPerson {

    /** Every day of the week in {@link #trainingDays}: Monday 1, Tuesday 2, ... Sunday 64. */
    public static final int EVERY_DAY = 127;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "program_id", nullable = false, updatable = false)
    private Long programId;

    @Column(name = "person_id", nullable = false, updatable = false)
    private Long personId;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "started_at", nullable = false)
    private Instant startedAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "ended_at")
    private Instant endedAt;

    // TINYINT is unsigned in SQL Server, so 127 fits; a short is what JDBC reads it as.
    @JdbcTypeCode(SqlTypes.TINYINT)
    @Column(name = "training_days")
    private Short trainingDays;

    protected ProgramPerson() {
    }

    ProgramPerson(Long programId, Long personId, Instant startedAt) {
        this.programId = programId;
        this.personId = personId;
        this.startedAt = startedAt;
    }

    public Long getId() {
        return id;
    }

    public Long getProgramId() {
        return programId;
    }

    public Long getPersonId() {
        return personId;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public Instant getEndedAt() {
        return endedAt;
    }

    public boolean isActive() {
        return endedAt == null;
    }

    /** Doing it again: from now, with everything they did before still there. */
    void comeBack(Instant at) {
        if (endedAt != null) {
            this.startedAt = at;
            this.endedAt = null;
        }
    }

    void stop(Instant at) {
        if (endedAt == null) {
            this.endedAt = at;
        }
    }

    public Integer getTrainingDays() {
        return trainingDays == null ? null : trainingDays.intValue();
    }

    /** None is not set, never "trains on no day". */
    void setTrainingDays(Integer days) {
        this.trainingDays = days == null || days == 0 ? null : days.shortValue();
    }
}
