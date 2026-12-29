package com.worktrac.backend.workoutset;

import java.time.Instant;

/**
 * The routine run a live set was logged in, as the device named it when the routine started.
 *
 * <p>{@code key} names the run (a UUID the device minted at Start); {@code routineId},
 * {@code routineName} and {@code startedAt} are what the server needs to open the run the first time
 * it sees the key, the way a workout is opened by its first set. {@code stepId} is the routine step
 * (routine_exercises.id) the set was logged at, or null for a set logged off-script in the run.
 *
 * <p>⚠️ <b>Nothing in here may refuse the set.</b> A live set is a durable write, and a definitive 4xx
 * permanently discards it from the outbox (workout-data-model.md, "resolveMeasure must reject as
 * little as possible"). So this carries no bean validation and is not {@code @Valid} on
 * {@code LogSetRequest}: a key that is blank or too long, a routine that has since been deleted, or a
 * step that is no longer in it simply leaves the set out of the run, or at no step -- never a 400.
 *
 * <p>{@code groupKey} (phase 2b) is shared by the runs of everyone who started a family routine
 * together ("Who's doing this?"); null, or absent from a build before it, for a run started alone.
 * Like the rest, it is read only when the run is opened and never refuses the set.
 * {@code RoutineRunService.attach} is where that leniency lives.
 *
 * <p>{@code programWorkoutId} is the program workout it was started from (V223), whose own numbers are then what
 * it aimed for; null for a routine started on its own, or by a build from before them.
 * {@code programWeek} is that workout's week as the device shows it, counting every time around (V235): kept with the
 * run for History, never checked.
 */
public record LogSetRoutineRun(String key, Long routineId, String routineName, Instant startedAt, Long stepId,
                               String groupKey, Long programWorkoutId, Integer programWeek) {
}
