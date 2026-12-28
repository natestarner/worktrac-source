package com.worktrac.backend.routine;

import com.worktrac.backend.common.WeightLimits;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.List;

/**
 * One person's target at one step moves, for the exercise they do there, from what it was to what it is now: a
 * suggested weight taken on the Log screen, its Undo, or the weights a timed routine's review keeps for next time.
 *
 * <p>{@code from} is what the person was looking at. The tap may wait hours for a signal, and a target
 * somebody has changed since is theirs to keep, so only one that still reads {@code from} moves.
 */
public record RaiseTargetRequest(@NotNull Long exerciseId, @NotNull @Valid Target from, @NotNull @Valid Target to) {

    /** Nothing in it is no target. {@code sets}: one for each set, from the first, where they differ. */
    public record Target(
            @DecimalMin(value = "0", message = "must be 0 or greater")
            @DecimalMax(value = WeightLimits.MAX, message = WeightLimits.MESSAGE) BigDecimal weight,
            @Min(value = 1, message = "must be 1 or greater") Integer reps,
            @Pattern(regexp = "lb|kg", message = "must be lb or kg") String unit,
            @Size(max = TargetSet.MAX, message = TargetSet.MAX_MESSAGE) List<@NotNull @Valid TargetSet> sets) {

        TargetValues values() {
            return TargetValues.of(weight, reps, null, unit);
        }

        List<TargetValues> everySet() {
            return sets == null ? List.of() : sets.stream().map(TargetSet::values).toList();
        }
    }
}
