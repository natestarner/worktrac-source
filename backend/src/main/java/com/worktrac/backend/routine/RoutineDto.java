package com.worktrac.backend.routine;

import java.time.Instant;
import java.util.List;

/**
 * A routine, and — when somebody else put it there — who.
 *
 * <p>{@code assignedByName} is a NAME and nothing more, exactly like {@code MembershipDto.ownerName}
 * and {@code ExerciseDto.createdByName}. It answers "where did this come from?" on the client's own
 * Routines list, which is what makes a program feel assigned rather than mysteriously present.
 *
 * <p>⚠️ <b>Null is legitimate and must render as naming nobody.</b> Three ways it happens: the
 * routine was built by the person themselves (the overwhelming majority), the assigning login has
 * since been removed ({@code ON DELETE SET NULL} — a client keeps the program they are following),
 * or the assigner has no person in this account to take a name from. Never print "null", and never
 * infer "self-made" from a null name alone — check {@code assignedAt}.
 *
 * <p>{@code timesDone}, {@code lastDoneAt} and {@code lastRunKey} (phase 1d) are the person's runs
 * of it that have at least one set: 0 / null / null for a routine never done. {@code lastRunKey}
 * lets the device tell whether the run it just finished is already counted (Routine complete's
 * "6th time"). Only {@code RoutineService.list} fills them, in one statement; a single routine
 * returned from a write carries zeroes, which the client never reads as a count (it refetches the
 * list after every write).
 */
public record RoutineDto(Long id, String name, List<RoutineExerciseDto> exercises,
                         String assignedByName, Instant assignedAt,
                         int timesDone, Instant lastDoneAt, String lastRunKey) {

    /**
     * ⚠️ Leaves {@code assignedByName} null. Resolving a user id to a name is a query, and this is
     * called once per routine in a list — see {@code RoutineService.list}, which resolves every name
     * in ONE lookup and fills them in afterwards. A convenience overload that took a repository
     * would put that query back inside the loop.
     */
    public static RoutineDto from(Routine routine) {
        return from(routine, null, null);
    }

    public static RoutineDto from(Routine routine, String assignedByName) {
        return from(routine, assignedByName, null);
    }

    public static RoutineDto from(Routine routine, String assignedByName, RoutineRunService.Tally tally) {
        return new RoutineDto(
                routine.getId(),
                routine.getName(),
                routine.getExercises().stream().map(RoutineExerciseDto::from).toList(),
                assignedByName,
                routine.getAssignedAt(),
                tally == null ? 0 : tally.timesDone(),
                tally == null ? null : tally.lastDoneAt(),
                tally == null ? null : tally.lastRunKey());
    }
}
