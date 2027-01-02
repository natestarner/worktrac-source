package com.worktrac.backend.program;

import com.worktrac.backend.cover.CoverDto;
import com.worktrac.backend.routine.ProgramStepTarget;
import com.worktrac.backend.routine.ProgramTargets;

import java.time.Instant;
import java.util.List;
import java.util.TreeMap;

/**
 * A program as one person sees it.
 *
 * <p>⚠️ Nothing here says what is next, done or left: {@code mine} carries the facts and the app works the
 * rest out in one place ({@code programPlan.js}), offline too.
 *
 * @param managedByName on a Family program, who made it, or null (name nobody)
 * @param editable      whether this login may change or delete it
 * @param mine          this person's own, or null when they have never started it
 * @param canShare      whether this login may share it by link, and so sees {@code shareCode}, its live link's
 *                      code or null
 * @param sourceName    on a copy added from a link, whose it was ("Pat S.", "Huddle"); null on any other
 * @param sourceShareCode that program's link while it is shared, so its page and Explore can say this person
 *                      has it
 * @param updateAvailable that program has changed since, and this login may change the copy
 * @param cover        the photo at the top of its page (V234), a creator's own or the one a copy came with, or null
 * @param canAddCover  this login is a creator and may put one on it
 * @param copyOfId      where people can't see each other, the program this copy was made from, so its page can say who
 *                      has one ({@link ProgramGiving}); null anywhere else
 * @param copyOfVersion that program's version then: started for them again it is this copy, unless it has changed since
 * @param people        everyone who is doing it now, this person included; empty where people can't see each other
 */
public record ProgramDto(Long id, String name, String note, int timesAround, boolean family,
                         String managedByName, boolean managedByYou, boolean editable, int version,
                         List<Workout> workouts, Mine mine, List<Long> people,
                         boolean canShare, String shareCode, String sourceName, String sourceShareCode,
                         boolean updateAvailable, List<Week> weeks, CoverDto cover, boolean canAddCover, Long copyOfId,
                         Integer copyOfVersion) {

    /** A week with a name or a note of its own (V222); the others aren't listed. */
    public record Week(int week, String name, String note) {
    }

    static List<Week> weeksOf(Program program) {
        return new TreeMap<>(program.getWeeks()).entrySet().stream()
                .map(week -> new Week(week.getKey(), week.getValue().name(), week.getValue().note())).toList();
    }

    /**
     * @param own     whether its routine lives only in this program, and so isn't on the Routines list
     * @param targets this person's own numbers for this workout (V223), which stand in for the routine's; null for none
     * @param plan    the sets and reps the program itself asks for in it (V227), for everyone doing it; null for none
     */
    public record Workout(Long id, int week, Long routineId, String name, String routineType, boolean own,
                          List<ProgramStepTarget> targets, List<ProgramTargets.PlanStep> plan) {

        static Workout from(ProgramWorkout workout, List<ProgramStepTarget> targets, List<ProgramTargets.PlanStep> plan) {
            return new Workout(workout.getId(), workout.getWeek(), workout.getRoutine().getId(),
                    workout.getRoutine().getName(), workout.getRoutine().getRoutineType(),
                    workout.getRoutine().getProgramId() != null, targets, plan);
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
