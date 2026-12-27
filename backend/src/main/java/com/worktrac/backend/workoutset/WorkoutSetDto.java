package com.worktrac.backend.workoutset;

import java.math.BigDecimal;
import java.time.Instant;

// restSeconds is null unless the set was logged live and wasn't the first of its
// exercise in the session -- see WorkoutSet.java for the full rule.
//
// durationSeconds is null for a strength set and populated (with reps 0) for a hold.
//
// elapsedSeconds, clockTimed and weightNotRecorded (phase 5) are new fields, so a build that predates
// them ignores them: it never sees a rep set's time as a hold, and shows an unrecorded weight as 0.
// clockTimed/weightNotRecorded are null (absent) unless true.
//
// distance and distanceUnit (V178) are null together: how far a timed set went, as entered.
//
// warmup (V195) is true on a set the person marked as a warm-up, null on any other.
public record WorkoutSetDto(Long id, Long sessionId, Long exerciseId, BigDecimal weight, int reps,
                             Integer durationSeconds, String unit, Instant createdAt, Integer restSeconds,
                             Integer elapsedSeconds, Boolean clockTimed, Boolean weightNotRecorded,
                             Boolean repsNotRecorded, BigDecimal distance, String distanceUnit,
                             Boolean assisted, Boolean warmup) {

    public static WorkoutSetDto from(WorkoutSet set) {
        return new WorkoutSetDto(set.getId(), set.getSession().getId(), set.getExercise().getId(),
                set.getWeight(), set.getReps(), set.getDurationSeconds(), set.getUnit(), set.getCreatedAt(),
                set.getRestSeconds(), set.getElapsedSeconds(), set.isClockTimed() ? Boolean.TRUE : null,
                set.isWeightNotRecorded() ? Boolean.TRUE : null, set.isRepsNotRecorded() ? Boolean.TRUE : null,
                set.getDistance(), set.getDistanceUnit(), set.isAssisted() ? Boolean.TRUE : null,
                set.isWarmup() ? Boolean.TRUE : null);
    }
}
