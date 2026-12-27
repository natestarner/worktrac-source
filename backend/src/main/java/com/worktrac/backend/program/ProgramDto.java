package com.worktrac.backend.program;

import com.worktrac.backend.routine.ProgramStepTarget;
import com.worktrac.backend.routine.ProgramTargets;

import java.time.Instant;
import java.util.List;

/**
 * A program as one person sees it.
 *
 * <p>⚠️ Nothing here says what is next, done or left: {@code mine} carries the facts and the app works the
 * rest out in one place ({@code programPlan.js}), offline too.
 *
 * @param managedByName on a Family program, who made it, or null (name nobody)
 * @param editable      whether this login may change or delete it
 * @param mine          this person's own, or null when they have never started it
 * @param people        everyone who is doing it now, this person included; empty where people can't see each other
 */
public record ProgramDto(Long id, String name, String note, int timesAround, boolean family,
                         String managedByName, boolean managedByYou, boolean editable, int version,
                         List<Workout> workouts, Mine mine, List<Long> people, List<Week> weeks) {

    /** A week with a name or a note of its own (V222); the others aren't listed. */
    public record Week(int week, String name, String note) {
    }

    /**
     * @param own        whether its routine lives only in this program, and so isn't on the Routines list
     * @param targets    the numbers this workout has of its own (V223), which stand in for the routine's; null for none
     * @param ownTargets whether they are this person's, or somebody else's sets and reps standing in
     */
    public record Workout(Long id, int week, Long routineId, String name, String routineType, boolean own,
                          List<ProgramStepTarget> targets, boolean ownTargets) {

        static Workout from(ProgramWorkout workout, ProgramTargets.Planned planned) {
            return new Workout(workout.getId(), workout.getWeek(), workout.getRoutine().getId(),
                    workout.getRoutine().getName(), workout.getRoutine().getRoutineType(),
                    workout.getRoutine().getProgramId() != null, planned == null ? null : planned.steps(),
                    planned != null && planned.own());
        }
    }

    /** @param trainingDays {@link ProgramPerson#EVERY_DAY}'s bits, or null */
    public record Mine(Instant startedAt, Instant endedAt, Integer trainingDays, List<Entry> entries) {
    }

    /** One {@link ProgramEntry}, oldest first in the list. */
    public record Entry(String key, String kind, int lap, Integer week, Long workoutId, String routineName,
                        Instant happenedAt) {

        static Entry from(ProgramEntry entry) {
            return new Entry(entry.getClientKey(), entry.getKind(), entry.getLap(), entry.getWeek(),
                    entry.getProgramWorkoutId(), entry.getRoutineName(), entry.getHappenedAt());
        }
    }
}
