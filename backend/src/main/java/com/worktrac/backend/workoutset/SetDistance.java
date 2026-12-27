package com.worktrac.backend.workoutset;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * How far a timed set went, in the unit it was entered in (V178). Optional on every set.
 *
 * <p>{@link #of} answers null for anything that isn't a distance this app can store, rather than
 * throwing: a set is a durable write, and a refused one is lost for good. The set keeps its time and
 * goes without its distance.
 *
 * <p>The client's twin is {@code frontend/src/utils/distance.js}; keep the limits in step.
 */
public record SetDistance(BigDecimal value, String unit) {

    public static final String MILES = "mi";
    public static final String KILOMETERS = "km";
    public static final String METERS = "m";

    private static final BigDecimal MAX_LONG_UNIT = new BigDecimal("999.99");
    private static final BigDecimal MAX_METERS = new BigDecimal("999999");

    public static SetDistance of(BigDecimal value, String unit) {
        if (value == null || unit == null) {
            return null;
        }
        BigDecimal max = switch (unit) {
            case MILES, KILOMETERS -> MAX_LONG_UNIT;
            case METERS -> MAX_METERS;
            default -> null;
        };
        // Compared before it is rounded, so an absurd number costs nothing to turn away.
        if (max == null || value.signum() <= 0 || value.compareTo(max) > 0) {
            return null;
        }
        BigDecimal rounded = value.setScale(2, RoundingMode.HALF_UP);
        return rounded.signum() > 0 ? new SetDistance(rounded, unit) : null;
    }
}
