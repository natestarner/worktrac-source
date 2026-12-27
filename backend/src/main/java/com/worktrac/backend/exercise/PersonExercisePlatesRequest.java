package com.worktrac.backend.exercise;

import com.worktrac.backend.common.WeightLimits;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Pattern;

import java.math.BigDecimal;

/**
 * The bar this person uses for this exercise (V199). The whole truth: a null {@code showPlates} leaves it to
 * the exercise, and a null {@code barWeight} is the usual bar.
 */
public record PersonExercisePlatesRequest(
        Boolean showPlates,
        @DecimalMin(value = "0", message = "must be 0 or greater")
        @DecimalMax(value = WeightLimits.MAX, message = WeightLimits.MESSAGE) BigDecimal barWeight,
        @Pattern(regexp = "lb|kg", message = "must be lb or kg") String barUnit) {

    @AssertTrue(message = "needs its unit")
    boolean isBarWeightWithUnit() {
        return barWeight == null || barUnit != null;
    }
}
