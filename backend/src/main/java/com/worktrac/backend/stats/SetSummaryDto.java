package com.worktrac.backend.stats;

import com.worktrac.backend.workoutset.WorkoutSet;

import java.math.BigDecimal;

// durationSeconds is non-null (and reps 0) for a set of a duration-tracked exercise -- see
// WorkoutSet. Consumers format on that, never on reps == 0, which is also a legal strength value.
//
// elapsedSeconds, clockTimed, weightNotRecorded and repsNotRecorded (phase 5, V148) say how a timed routine's step was done
// (WorkoutSet#recordTimedStep): null unless set, so every other set reads exactly as before and a build
// that predates them ignores them. They are History content, covered by the set's row_version.
//
// distance and distanceUnit (V178) are null together: how far a timed set went, as entered.
//
// assisted is true on a set of a machine whose weight is help (V188), null on any other, so every fold on
// the device ranks it as SetMeasures does without needing the catalog.
//
// warmup (V195) is true on a set the person marked as a warm-up, null on any other.
public record SetSummaryDto(BigDecimal weight, int reps, Integer durationSeconds, String unit,
                            Integer elapsedSeconds, Boolean clockTimed, Boolean weightNotRecorded,
                            Boolean repsNotRecorded, BigDecimal distance, String distanceUnit, Boolean assisted,
                            Boolean warmup) {

    public SetSummaryDto(BigDecimal weight, int reps, Integer durationSeconds, String unit) {
        this(weight, reps, durationSeconds, unit, null, null, null, null, null, null, null, null);
    }

    public static SetSummaryDto of(WorkoutSet set) {
        return new SetSummaryDto(set.getWeight(), set.getReps(), set.getDurationSeconds(), set.getUnit(),
                set.getElapsedSeconds(), set.isClockTimed() ? Boolean.TRUE : null,
                set.isWeightNotRecorded() ? Boolean.TRUE : null, set.isRepsNotRecorded() ? Boolean.TRUE : null,
                set.getDistance(), set.getDistanceUnit(), set.isAssisted() ? Boolean.TRUE : null,
                set.isWarmup() ? Boolean.TRUE : null);
    }
}
