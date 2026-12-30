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
 * One person's own targets for a routine's steps ("Your targets", phase 2a), and nothing else: what
 * somebody who may not change a family routine's steps can still change. The WHOLE truth about this
 * person's targets on this routine, like RoutineRequest is about the routine: a step left out has no
 * target of theirs afterwards.
 *
 * <p>A step id that is not (or no longer) one of the routine's steps is skipped, never a 400: a draft
 * opened before somebody else removed that step would otherwise lose every other target in it.
 */
public record RoutineTargetsRequest(
        @NotNull @Size(max = 100, message = "cannot hold more than 100 steps")
        List<@Valid StepTarget> targets) {

    /** The same rules as a row of RoutineExerciseRequest: a weight needs its unit, reps are 1 or more. */
    public record StepTarget(
            @NotNull Long stepId,
            @DecimalMin(value = "0", message = "must be 0 or greater")
        @DecimalMax(value = WeightLimits.MAX, message = WeightLimits.MESSAGE) BigDecimal targetWeight,
            @Min(value = 1, message = "must be 1 or greater") Integer targetReps,
            @Pattern(regexp = "lb|kg", message = "must be lb or kg") String targetUnit,
            // A different target for each set (TargetSet): null leaves what is there.
            @Size(max = TargetSet.MAX, message = TargetSet.MAX_MESSAGE) List<@NotNull @Valid TargetSet> targetSets,
            // How many sets (RoutineExerciseRequest): null leaves what is there, 0 is no number.
            @Min(value = 0, message = "must be 0 or more")
            @Max(value = TargetSet.MAX, message = TargetSet.MAX_MESSAGE) Integer targetSetCount,
            // The exercise they do and their targets for it (RoutineExerciseRequest): null leaves each.
            Long chosenExerciseId,
            @Size(max = 50, message = "cannot hold more than 50 targets")
            List<@NotNull @Valid ExerciseTarget> alternativeTargets,
            // The top of a rep range (RoutineExerciseRequest).
            @Min(value = 0, message = "must be 0 or more") Integer targetRepsMax) {
    }
}
