package com.worktrac.backend.routine;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Embeddable;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * What one routine held for one person, shared by every run started from it until it changes (V185, V186).
 * History: written once by {@link RoutineRunPlans}, never changed.
 */
@Entity
@Table(name = "routine_run_plans")
public class RoutineRunPlan {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "person_id", nullable = false, updatable = false)
    private Long personId;

    @Column(name = "routine_id", nullable = false, updatable = false)
    private Long routineId;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @ElementCollection
    @CollectionTable(name = "routine_run_plan_steps", joinColumns = @JoinColumn(name = "plan_id"))
    @OrderBy("position ASC")
    private List<Step> steps = new ArrayList<>();

    /**
     * One step as it stood. {@code chosenExerciseId} is what the person does there instead of
     * {@code exerciseId}, or null; {@code rounds} is how many times it plays; {@code plannedSeconds} is a
     * timed routine's countdown. Two plans are the same when every step is equal.
     */
    @Embeddable
    public record Step(
            @Column(name = "position", nullable = false, updatable = false) int position,
            @Column(name = "routine_step_id", nullable = false, updatable = false) Long stepId,
            @Column(name = "exercise_id", nullable = false, updatable = false) Long exerciseId,
            @Column(name = "chosen_exercise_id", updatable = false) Long chosenExerciseId,
            @Column(name = "rounds", nullable = false, updatable = false) int rounds,
            @Column(name = "planned_seconds", updatable = false) Integer plannedSeconds) {
    }

    protected RoutineRunPlan() {
    }

    RoutineRunPlan(Long personId, Long routineId, Instant createdAt, List<Step> steps) {
        this.personId = personId;
        this.routineId = routineId;
        this.createdAt = createdAt;
        this.steps = new ArrayList<>(steps);
    }

    public Long getId() {
        return id;
    }

    public List<Step> getSteps() {
        return steps;
    }
}
