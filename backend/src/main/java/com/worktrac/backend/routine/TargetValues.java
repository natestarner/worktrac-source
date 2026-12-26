package com.worktrac.backend.routine;

import java.math.BigDecimal;

/** A target as written: a weight with its unit, reps, both, or nothing. */
record TargetValues(BigDecimal weight, Integer reps, String unit) {

    static final TargetValues NONE = new TargetValues(null, null, null);

    static TargetValues of(BigDecimal weight, Integer reps, String unit) {
        // A weight with no unit can't be read, so it is no weight (RoutineExerciseRequest.hasWeightTarget).
        BigDecimal w = weight != null && unit != null ? weight : null;
        return new TargetValues(w, reps, w == null ? null : unit);
    }

    boolean isEmpty() {
        return weight == null && reps == null;
    }

    /** Equal as numbers: 95 and 95.00 are the same weight, which {@code equals} denies. */
    boolean sameAs(TargetValues other) {
        boolean sameWeight = weight == null || other.weight == null
                ? weight == other.weight
                : weight.compareTo(other.weight) == 0;
        return sameWeight && java.util.Objects.equals(reps, other.reps) && java.util.Objects.equals(unit, other.unit);
    }
}
