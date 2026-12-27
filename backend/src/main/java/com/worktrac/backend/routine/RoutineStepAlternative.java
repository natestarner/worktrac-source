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
 * An exercise that can stand in for a step's own (V182), with its own short note. Part of the routine:
 * everyone who has it sees the same ones. Which one a person does is {@link RoutineStepChoice}.
 */
@Entity
@Table(name = "routine_step_alternatives")
public class RoutineStepAlternative {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "routine_exercise_id", nullable = false, updatable = false)
    private RoutineExercise step;

    // Eager: every reader needs the name, and it then comes in the statement that reads the alternatives.
    @ManyToOne(fetch = FetchType.EAGER, optional = false)
    @JoinColumn(name = "exercise_id", nullable = false, updatable = false)
    private Exercise exercise;

    @Column(name = "sort_order", nullable = false)
    private int sortOrder;

    @Column(name = "note", length = 200)
    private String note;

    protected RoutineStepAlternative() {
    }

    RoutineStepAlternative(RoutineExercise step, Exercise exercise) {
        this.step = step;
        this.exercise = exercise;
    }

    public Exercise getExercise() {
        return exercise;
    }

    public int getSortOrder() {
        return sortOrder;
    }

    public String getNote() {
        return note;
    }

    void place(int sortOrder, String note) {
        this.sortOrder = sortOrder;
        this.note = note == null || note.isBlank() ? null : note.trim();
    }

    /** An alternative as it is written: which exercise, and its note. */
    record Values(Exercise exercise, String note) {
    }

    Values values() {
        return new Values(exercise, note);
    }
}
