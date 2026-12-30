package com.worktrac.backend.routine;

import java.math.BigDecimal;
import java.util.Objects;

/**
 * A target: a weight with its unit, reps, both, or nothing. {@code repsMax} (V221) is the top of a rep range,
 * "6 to 8", with {@code reps} its bottom. As a save sends it, null is a build from before ranges and 0 is no
 * range; {@link #over} settles it.
 */
record TargetValues(BigDecimal weight, Integer reps, Integer repsMax, String unit) {

    static final TargetValues NONE = new TargetValues(null, null, null, null);

    static TargetValues of(BigDecimal weight, Integer reps, Integer repsMax, String unit) {
        // A weight with no unit can't be read, so it is no weight (RoutineExerciseRequest.hasWeightTarget).
        BigDecimal w = weight != null && unit != null ? weight : null;
        return new TargetValues(w, reps, repsMax, w == null ? null : unit);
    }

    TargetValues withoutWeight() {
        return new TargetValues(null, reps, repsMax, null);
    }

    boolean isEmpty() {
        return weight == null && reps == null;
    }

    /**
     * As it is stored in place of {@code held} (null for nothing). A build that says nothing of a range leaves
     * the one there is, unless it changed the reps under it: what was typed is then the target.
     */
    TargetValues over(TargetValues held) {
        Integer max = repsMax != null ? repsMax : held != null && Objects.equals(reps, held.reps) ? held.repsMax : null;
        return new TargetValues(weight, reps, reps != null && max != null && max > reps ? max : null, unit);
    }

    /** The same weight and reps, whatever the range. Equal as numbers: 95 and 95.00, which {@code equals} denies. */
    boolean sameAs(TargetValues other) {
        boolean sameWeight = weight == null || other.weight == null
                ? weight == other.weight
                : weight.compareTo(other.weight) == 0;
        return sameWeight && Objects.equals(reps, other.reps) && Objects.equals(unit, other.unit);
    }
}
