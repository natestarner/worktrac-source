package com.worktrac.backend.routine;

import com.worktrac.backend.common.WeightLimits;
import com.fasterxml.jackson.annotation.JsonIgnore;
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
 * A person's target at a step for an exercise that ISN'T the routine's own (V184), on the way in and out.
 * The routine's own stays in the row's own fields, which is all a build from before alternatives knows.
 *
 * <p>In a request, a null list of these leaves what is there; a list is the whole truth about them.
 */
public record ExerciseTarget(
        @NotNull Long exerciseId,
        @DecimalMin(value = "0", message = "must be 0 or greater")
        @DecimalMax(value = WeightLimits.MAX, message = WeightLimits.MESSAGE) BigDecimal targetWeight,
        @Min(value = 1, message = "must be 1 or greater") Integer targetReps,
        @Min(value = 0, message = "must be 0 or more") Integer targetRepsMax,
        @Pattern(regexp = "lb|kg", message = "must be lb or kg") String targetUnit,
        @Size(max = TargetSet.MAX, message = TargetSet.MAX_MESSAGE) List<@NotNull @Valid TargetSet> targetSets,
        @Min(value = 0, message = "must be 0 or more")
        @Max(value = TargetSet.MAX, message = TargetSet.MAX_MESSAGE) Integer targetSetCount) {

    static ExerciseTarget from(RoutineStepTarget target) {
        List<TargetValues> every = target.everySet();
        return new ExerciseTarget(target.getExerciseId(), target.getTargetWeight(), target.getTargetReps(),
                target.firstSet().repsMax(), target.getTargetUnit(), every.isEmpty() ? null : every.stream().map(TargetSet::from).toList(),
                target.getSetCount());
    }

    @JsonIgnore
    TargetValues values() {
        return TargetValues.of(targetWeight, targetReps, targetRepsMax, targetUnit);
    }
}
