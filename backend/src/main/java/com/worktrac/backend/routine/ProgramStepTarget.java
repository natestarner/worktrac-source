package com.worktrac.backend.routine;

import com.worktrac.backend.common.WeightLimits;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.List;

/**
 * What a person aims for at one step of a routine, in one workout of a program (V223), on the way in and out:
 * the fields a routine's step has for it ({@link RoutineExerciseDto}), so the app puts one over the other.
 */
public record ProgramStepTarget(
        @NotNull Long stepId,
        @DecimalMin(value = "0", message = "must be 0 or greater")
        @DecimalMax(value = WeightLimits.MAX, message = WeightLimits.MESSAGE) BigDecimal targetWeight,
        @Min(value = 1, message = "must be 1 or greater") Integer targetReps,
        @Min(value = 0, message = "must be 0 or more") Integer targetRepsMax,
        @Pattern(regexp = "lb|kg", message = "must be lb or kg") String targetUnit,
        // Every set's, from the first, where they differ; null or empty where one is for them all.
        @Size(max = TargetSet.MAX, message = TargetSet.MAX_MESSAGE) List<@NotNull @Valid TargetSet> targetSets,
        @Min(value = 0, message = "must be 0 or more")
        @Max(value = TargetSet.MAX, message = TargetSet.MAX_MESSAGE) Integer targetSetCount) {

    /** One per set from the first, or the one that is for every set. */
    List<TargetValues> everySet() {
        return targetSets == null || targetSets.isEmpty()
                ? List.of(TargetValues.of(targetWeight, targetReps, targetRepsMax, targetUnit).over(null))
                : targetSets.stream().map(set -> set.values().over(null)).toList();
    }

    /** The same numbers at another step. */
    public ProgramStepTarget at(Long step) {
        return new ProgramStepTarget(step, targetWeight, targetReps, targetRepsMax, targetUnit, targetSets, targetSetCount);
    }

    Integer setCount() {
        return targetSetCount == null || targetSetCount == 0 ? null : targetSetCount;
    }

    static ProgramStepTarget of(Long stepId, Integer setCount, List<TargetValues> sets) {
        TargetValues first = sets.getFirst();
        return new ProgramStepTarget(stepId, first.weight(), first.reps(), first.repsMax(), first.unit(),
                sets.size() < 2 ? null : sets.stream().map(TargetSet::from).toList(), setCount);
    }
}
