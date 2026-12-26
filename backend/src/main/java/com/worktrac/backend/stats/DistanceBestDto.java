package com.worktrac.backend.stats;

import com.worktrac.backend.workoutset.WorkoutSet;

import java.math.BigDecimal;
import java.time.Instant;

// The set behind a distance record (Longest distance, Best pace), as it was entered. Both records name
// one set and need the same three facts, distance, unit and time, so the client works out the pace and
// converts to the unit it shows; no rounded pace is ever sent (SetMeasures#speed is the ranking).
public record DistanceBestDto(BigDecimal distance, String distanceUnit, Integer durationSeconds,
                              Instant sessionStartedAt) {

    static DistanceBestDto of(WorkoutSet set) {
        return set == null ? null : new DistanceBestDto(set.getDistance(), set.getDistanceUnit(),
                set.getDurationSeconds(), set.getSession().getStartedAt());
    }
}
