package com.worktrac.backend.routine;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.math.BigDecimal;

/**
 * One set a person was aiming for in one run of a routine (V181), copied from their own targets when the
 * run opened ({@link RoutineTargets#keepForRun}). History: written once, never changed, whatever happens
 * to the target, the step or the routine afterwards.
 */
@Entity
@Table(name = "routine_run_targets")
public class RoutineRunTarget {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "routine_run_id", nullable = false, updatable = false)
    private Long runId;

    @Column(name = "routine_step_id", nullable = false, updatable = false)
    private Long stepId;

    @Column(name = "position", nullable = false, updatable = false)
    private int position;

    @Column(name = "set_count", updatable = false)
    private Integer setCount;

    @Column(name = "target_weight", precision = 6, scale = 2, updatable = false)
    private BigDecimal targetWeight;

    @Column(name = "target_reps", updatable = false)
    private Integer targetReps;

    @Column(name = "target_unit", length = 2, updatable = false)
    private String targetUnit;

    protected RoutineRunTarget() {
    }

    RoutineRunTarget(Long runId, Long stepId, int position, Integer setCount, TargetValues values) {
        this.runId = runId;
        this.stepId = stepId;
        this.position = position;
        this.setCount = setCount;
        this.targetWeight = values.weight();
        this.targetReps = values.reps();
        this.targetUnit = values.unit();
    }
}
