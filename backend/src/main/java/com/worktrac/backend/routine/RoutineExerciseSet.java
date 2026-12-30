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

/**
 * The reps a routine plans for one later set of a step (V226): position 2 and up, the first set's being on the
 * {@link RoutineExercise} itself. Written only through it.
 */
@Entity
@Table(name = "routine_exercise_sets")
public class RoutineExerciseSet {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "routine_exercise_id", nullable = false, updatable = false)
    private RoutineExercise step;

    @Column(name = "position", nullable = false, updatable = false)
    private int position;

    @Column(name = "target_reps")
    private Integer reps;

    @Column(name = "target_reps_max")
    private Integer repsMax;

    protected RoutineExerciseSet() {
    }

    RoutineExerciseSet(RoutineExercise step, int position) {
        this.step = step;
        this.position = position;
    }

    int getPosition() {
        return position;
    }

    PlanTarget.Reps getReps() {
        return new PlanTarget.Reps(reps, repsMax);
    }

    void setReps(PlanTarget.Reps planned) {
        this.reps = planned.reps();
        this.repsMax = planned.repsMax();
    }
}
