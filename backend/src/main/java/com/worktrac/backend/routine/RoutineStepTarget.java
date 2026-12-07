package com.worktrac.backend.routine;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.math.BigDecimal;

/**
 * One person's own targets for one step of a routine ("Your targets", V139, phase 2a): the ONE home
 * for targets, on every routine, the creator's included and trainer programs' too. What everyone
 * shares lives on the step ({@link RoutineExercise}); what is personal lives here.
 *
 * <p>Plain ids rather than associations: the step cascades in the database, and {@code personId} is
 * a soft reference (V139 says why). Every read filters by person.
 *
 * <p><b>A prescription, not a limit</b>, like the targets it replaced: nothing validates a logged set
 * against it.
 */
@Entity
@Table(name = "routine_step_targets")
public class RoutineStepTarget {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "routine_exercise_id", nullable = false, updatable = false)
    private Long stepId;

    @Column(name = "person_id", nullable = false, updatable = false)
    private Long personId;

    // The unit is stamped beside the weight, never recomputed from the account's default
    // (CK_routine_step_targets_unit), exactly as on workout_sets.
    @Column(name = "target_weight", precision = 6, scale = 2)
    private BigDecimal targetWeight;

    @Column(name = "target_reps")
    private Integer targetReps;

    @Column(name = "target_unit", length = 2)
    private String targetUnit;

    protected RoutineStepTarget() {
    }

    public RoutineStepTarget(Long stepId, Long personId) {
        this.stepId = stepId;
        this.personId = personId;
    }

    public Long getId() {
        return id;
    }

    public Long getStepId() {
        return stepId;
    }

    public Long getPersonId() {
        return personId;
    }

    public BigDecimal getTargetWeight() {
        return targetWeight;
    }

    public Integer getTargetReps() {
        return targetReps;
    }

    public String getTargetUnit() {
        return targetUnit;
    }

    /** All three together; a null weight clears the unit too (RoutineExercise.setTarget's rule). */
    public void set(BigDecimal weight, Integer reps, String unit) {
        this.targetWeight = weight;
        this.targetReps = reps;
        this.targetUnit = weight == null ? null : unit;
    }

    public boolean isEmpty() {
        return targetWeight == null && targetReps == null;
    }
}
