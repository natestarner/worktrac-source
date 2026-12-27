package com.worktrac.backend.workoutset;

import java.time.Instant;

/**
 * Starting a timed routine starts the workout (phase 5): when the routine started on the device, and
 * the run it starts, named the way a live set names it. A durable write from the outbox, so nothing
 * here is validated: a missing time is now, a run that cannot be opened is simply left out,
 * and so is a {@code timeZone} we don't know.
 */
public record StartWorkoutRequest(Instant startedAt, LogSetRoutineRun routineRun, String timeZone) {
}
