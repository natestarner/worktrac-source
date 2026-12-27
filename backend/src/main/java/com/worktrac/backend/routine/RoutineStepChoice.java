package com.worktrac.backend.routine;

import com.worktrac.backend.exercise.Exercise;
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
 * The exercise one person does at a step instead of the routine's own (V183). No row: they do the
 * routine's. Written only by {@link RoutineChoices}. Plain ids for the step and the person, for
 * {@link RoutineStepTarget}'s reasons.
 */
@Entity
@Table(name = "routine_step_choices")
public class RoutineStepChoice {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "routine_exercise_id", nullable = false, updatable = false)
    private Long stepId;

    @Column(name = "person_id", nullable = false, updatable = false)
    private Long personId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "exercise_id", nullable = false)
    private Exercise exercise;

    protected RoutineStepChoice() {
    }

    RoutineStepChoice(Long stepId, Long personId, Exercise exercise) {
        this.stepId = stepId;
        this.personId = personId;
        this.exercise = exercise;
    }

    public Long getStepId() {
        return stepId;
    }

    public Long getPersonId() {
        return personId;
    }

    public Exercise getExercise() {
        return exercise;
    }

    void setExercise(Exercise exercise) {
        this.exercise = exercise;
    }
}
