package com.worktrac.backend.routine;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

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

    // Which exercise this is a target for (V184): null for the step's own, which is all an older build knows.
    @Column(name = "exercise_id", updatable = false)
    private Long exerciseId;

    // The unit is stamped beside the weight, never recomputed from the account's default
    // (CK_routine_step_targets_unit), exactly as on workout_sets.
    @Column(name = "target_weight", precision = 6, scale = 2)
    private BigDecimal targetWeight;

    @Column(name = "target_reps")
    private Integer targetReps;

    // The top of a rep range (V221), targetReps being its bottom; null for one number.
    @Column(name = "target_reps_max")
    private Integer targetRepsMax;

    @Column(name = "target_unit", length = 2)
    private String targetUnit;

    // How many sets they plan (V180), on a self-paced routine; null for no number. A timed one has rounds.
    @Column(name = "target_set_count")
    private Integer setCount;

    // A different target for each set (V176): positions 2 and up, this row being the first. Empty when
    // the one target is for every set. Always read with its target (RoutineStepTargetRepository).
    @OneToMany(mappedBy = "target", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("position")
    private List<RoutineStepTargetSet> laterSets = new ArrayList<>();

    protected RoutineStepTarget() {
    }

    public RoutineStepTarget(Long stepId, Long personId, Long exerciseId) {
        this.stepId = stepId;
        this.personId = personId;
        this.exerciseId = exerciseId;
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

    public Long getExerciseId() {
        return exerciseId;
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

    public Integer getSetCount() {
        return setCount;
    }

    void setSetCount(Integer setCount) {
        this.setCount = setCount;
    }

    /** All together; a null weight clears the unit too (RoutineExercise.setTarget's rule). */
    void set(TargetValues values) {
        this.targetWeight = values.weight();
        this.targetReps = values.reps();
        this.targetRepsMax = values.repsMax();
        this.targetUnit = values.weight() == null ? null : values.unit();
    }

    /** Nothing planned at all. A blank first set with later ones after it is still a plan. */
    public boolean isEmpty() {
        return targetWeight == null && targetReps == null && setCount == null && laterSets.isEmpty();
    }

    /** Its sets and reps, without the weight, or null when it has neither. */
    PlanTarget plan() {
        return PlanTarget.of(setCount, laterSets.isEmpty() ? List.of(firstSet()) : everySet());
    }

    TargetValues firstSet() {
        return new TargetValues(targetWeight, targetReps, targetRepsMax, targetUnit);
    }

    /** Every set's target from the first, or an empty list when the one target is for all of them. */
    List<TargetValues> everySet() {
        if (laterSets.isEmpty()) {
            return List.of();
        }
        List<TargetValues> all = new ArrayList<>();
        all.add(firstSet());
        laterSets.forEach(set -> all.add(set.values()));
        return all;
    }

    /**
     * The sets after the first become exactly {@code values}. Rows are changed in place by position:
     * replacing them would insert before Hibernate deletes, against the unique (target, position).
     */
    void setLaterSets(List<TargetValues> values) {
        laterSets.removeIf(set -> set.getPosition() > values.size() + 1);
        for (int i = 0; i < values.size(); i++) {
            int position = i + 2;
            RoutineStepTargetSet row = laterSets.stream().filter(s -> s.getPosition() == position).findFirst()
                    .orElse(null);
            if (row == null) {
                row = new RoutineStepTargetSet(this, position);
                laterSets.add(row);
            }
            row.set(values.get(i));
        }
    }
}
