package com.worktrac.backend.stats;

import java.time.LocalDate;

// One entry per calendar day (in the caller's zone) that has at least one session, feeding the
// consistency heatmap. Only days with activity are emitted -- the client fills the empty squares,
// so a household training 3x/week sends ~78 entries for six months rather than 182.
// setCount and activeSeconds drive the square's intensity, whichever reads darker, so a 40-minute
// cardio night (one or two sets) no longer looks like a light day; sessionCount covers the rare
// two-workouts-in-a-day case. activeSeconds is the day's time recorded on sets (holds, carries,
// cardio), the same sum as WeeklyPointDto.totalHoldSeconds -- never how long a workout was open or
// time spent resting. Added 2026-12-04; older clients ignore it.
public record WorkoutDayDto(LocalDate date, int sessionCount, int setCount, int activeSeconds) {
}
