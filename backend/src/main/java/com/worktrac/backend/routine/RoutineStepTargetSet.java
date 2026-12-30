package com.worktrac.backend.routine;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

import java.math.BigDecimal;

/**
 * One person's target for one later set of a step (V176): position 2 and up. Position 1 is the
 * {@link RoutineStepTarget} itself. On a timed routine a set is a round. Written only through its target.
 */
@Entity
@Table(name = "routine_step_target_sets")
public class RoutineStepTargetSet {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "step_target_id", nullable = false, updatable = false)
    private RoutineStepTarget target;

    @Column(name = "position", nullable = false, updatable = false)
    private int position;

    @Column(name = "target_weight", precision = 6, scale = 2)
    private BigDecimal targetWeight;

    @Column(name = "target_reps")
    private Integer targetReps;

    // The top of a rep range (V221), targetReps being its bottom; null for one number.
    @Column(name = "target_reps_max")
    private Integer targetRepsMax;

    @Column(name = "target_unit", length = 2)
    private String targetUnit;

    protected RoutineStepTargetSet() {
    }

    RoutineStepTargetSet(RoutineStepTarget target, int position) {
        this.target = target;
        this.position = position;
    }

    void set(TargetValues values) {
        this.targetWeight = values.weight();
        this.targetReps = values.reps();
        this.targetRepsMax = values.repsMax();
        this.targetUnit = values.unit();
    }

    TargetValues values() {
        return new TargetValues(targetWeight, targetReps, targetRepsMax, targetUnit);
    }

    int getPosition() {
        return position;
    }
}
