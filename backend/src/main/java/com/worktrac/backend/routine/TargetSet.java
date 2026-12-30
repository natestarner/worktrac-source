package com.worktrac.backend.routine;

import com.worktrac.backend.common.WeightLimits;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;

import java.math.BigDecimal;

/**
 * One set's target in {@code targetSets}, on the way in and out: a person's different target for each
 * set of a step (V176; on a timed routine, each round). The list starts at the FIRST set, so its first
 * entry is the step's own targetWeight / targetReps / targetUnit again.
 *
 * <p><b>In a request, null means "leave it"</b>: a build from before V176 sends no {@code targetSets},
 * and its save must not wipe the rounds somebody planned ({@link RoutineTargets}). An empty list is one
 * target for every set.
 */
public record TargetSet(
        @DecimalMin(value = "0", message = "must be 0 or greater")
        @DecimalMax(value = WeightLimits.MAX, message = WeightLimits.MESSAGE) BigDecimal targetWeight,
        @Min(value = 1, message = "must be 1 or greater") Integer targetReps,
        // The top of a rep range (V221): null is a build from before them, 0 no range (TargetValues).
        @Min(value = 0, message = "must be 0 or more") Integer targetRepsMax,
        @Pattern(regexp = "lb|kg", message = "must be lb or kg") String targetUnit) {

    /** More than any routine repeats (Routine rounds stop at 10); a bound, not a rule. */
    static final int MAX = 20;
    static final String MAX_MESSAGE = "cannot hold more than 20 sets";

    static TargetSet from(TargetValues values) {
        return new TargetSet(values.weight(), values.reps(), values.repsMax(), values.unit());
    }

    TargetValues values() {
        return TargetValues.of(targetWeight, targetReps, targetRepsMax, targetUnit);
    }
}
