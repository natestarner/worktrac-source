package com.worktrac.backend.routine;

import com.worktrac.backend.common.WeightLimits;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

import java.math.BigDecimal;

/**
 * A suggested weight taken on the Log screen, or its Undo: one person's target at one step, for the
 * exercise they do there, from what it was to what it is now.
 *
 * <p>{@code from} is what the person was looking at. The tap may wait hours for a signal, and a target
 * somebody has changed since is theirs to keep, so only one that still reads {@code from} moves.
 */
public record RaiseTargetRequest(@NotNull Long exerciseId, @NotNull @Valid Target from, @NotNull @Valid Target to) {

    public record Target(
            @NotNull @DecimalMin(value = "0", message = "must be 0 or greater")
            @DecimalMax(value = WeightLimits.MAX, message = WeightLimits.MESSAGE) BigDecimal weight,
            @NotNull @Min(value = 1, message = "must be 1 or greater") Integer reps,
            @NotNull @Pattern(regexp = "lb|kg", message = "must be lb or kg") String unit) {

        TargetValues values() {
            return TargetValues.of(weight, reps, null, unit);
        }
    }
}
