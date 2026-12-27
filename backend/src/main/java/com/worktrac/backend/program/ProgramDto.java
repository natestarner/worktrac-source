package com.worktrac.backend.program;

import com.worktrac.backend.routine.RoutineDto;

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
 * @param routines      the routines in it, each once, with this person's targets. Null in the list, which
 *                      would otherwise carry every step of every program
 */
public record ProgramDto(Long id, String name, String note, int timesAround, boolean family,
                         String managedByName, boolean managedByYou, boolean editable, int version,
                         List<Workout> workouts, Mine mine, List<Long> people, List<RoutineDto> routines) {

    /** @param own whether its routine lives only in this program, and so isn't on the Routines list */
    public record Workout(Long id, int week, Long routineId, String name, String routineType, boolean own) {

        static Workout from(ProgramWorkout workout) {
            return new Workout(workout.getId(), workout.getWeek(), workout.getRoutine().getId(),
                    workout.getRoutine().getName(), workout.getRoutine().getRoutineType(),
                    workout.getRoutine().getProgramId() != null);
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
