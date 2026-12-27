package com.worktrac.backend.workoutset;

import com.worktrac.backend.common.WeightLimits;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;

// durationSeconds mirrors LogSetRequest: sent instead of a rep count when correcting a set of a
// duration-tracked exercise. Which measure is legal depends on the exercise, so the pairing is
// resolved in WorkoutSetService rather than by bean validation here.
//
// ⚠️ distance absent means "leave the stored one alone", not "clear it": an App Store build and the
// Watch edit a set without knowing it has one, and an edit of the time would otherwise erase it. 0 is
// how a build that knows clears it. No bean validation, as in LogSetRequest.
//
// warmup (V190) works the same way: true marks the set, false takes the mark off, and absent leaves it
// alone, so an app or a Watch that has never heard of warm-ups can correct one without unmarking it.
public record EditSetRequest(
        @NotNull @DecimalMin(value = "0", message = "must be 0 or greater")
        @DecimalMax(value = WeightLimits.MAX, message = WeightLimits.MESSAGE) BigDecimal weight,
        @NotNull @Min(value = 0, message = "must be 0 or greater") Integer reps,
        @Min(value = 1, message = "must be 1 or greater") Integer durationSeconds,
        BigDecimal distance,
        String distanceUnit,
        Boolean warmup
) {

    // The shape before warm-ups (V190), kept so existing callers and tests compile.
    public EditSetRequest(BigDecimal weight, Integer reps, Integer durationSeconds, BigDecimal distance,
                          String distanceUnit) {
        this(weight, reps, durationSeconds, distance, distanceUnit, null);
    }

    // The shape before distance (V178), kept so existing callers and tests compile.
    public EditSetRequest(BigDecimal weight, Integer reps, Integer durationSeconds) {
        this(weight, reps, durationSeconds, null, null);
    }

    // The pre-duration shape, kept so existing callers and tests keep compiling.
    public EditSetRequest(BigDecimal weight, Integer reps) {
        this(weight, reps, null);
    }
}
