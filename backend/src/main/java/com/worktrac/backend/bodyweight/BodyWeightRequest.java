package com.worktrac.backend.bodyweight;

import com.worktrac.backend.common.WeightLimits;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

import java.math.BigDecimal;

/** One day's weight. A queued write, so only what can't be a weight is refused. */
public record BodyWeightRequest(
        @NotNull
        @DecimalMin(value = "0", inclusive = false, message = "must be more than 0")
        @DecimalMax(value = WeightLimits.MAX, message = WeightLimits.MESSAGE) BigDecimal weight,
        @NotNull @Pattern(regexp = "lb|kg", message = "must be lb or kg") String unit) {
}
