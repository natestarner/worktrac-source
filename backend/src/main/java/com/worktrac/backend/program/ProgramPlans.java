package com.worktrac.backend.program;

import com.worktrac.backend.routine.PlanTarget;
import com.worktrac.backend.routine.RoutineExercise;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * A program's sets and reps by week (V227), taken from the program it was added from. Each of a copy's workouts and
 * steps knows which one of the source's it came from, and that is all this goes by. Pure.
 */
final class ProgramPlans {

    private ProgramPlans() {
    }

    /**
     * What each of the copy's workouts that is still the source's would hold, by the copy's own workouts and steps.
     * One the person put in, or swapped for a routine of their own, isn't in it.
     *
     * @param plans the source's, by its own workouts and steps
     */
    static Map<Long, Map<Long, PlanTarget>> taken(Program copy, Program source, Map<Long, Map<Long, PlanTarget>> plans) {
        Map<Long, ProgramWorkout> theirs = new HashMap<>();
        source.getWorkouts().forEach(workout -> theirs.put(workout.getId(), workout));
        Map<Long, Map<Long, PlanTarget>> out = new HashMap<>();
        for (ProgramWorkout row : copy.getWorkouts()) {
            ProgramWorkout from = row.getSourceWorkoutId() == null ? null : theirs.get(row.getSourceWorkoutId());
            if (from == null || !from.getRoutine().getId().equals(row.getRoutine().getSourceRoutineId())) {
                continue;
            }
            Map<Long, PlanTarget> plan = plans.getOrDefault(from.getId(), Map.of());
            Map<Long, PlanTarget> mine = new LinkedHashMap<>();
            for (RoutineExercise step : row.getRoutine().getExercises()) {
                if (step.getSourceStepId() != null && plan.containsKey(step.getSourceStepId())) {
                    mine.put(step.getId(), plan.get(step.getSourceStepId()));
                }
            }
            out.put(row.getId(), mine);
        }
        return out;
    }

    /** The weeks of the source whose sets and reps the copy doesn't have, in order. */
    static List<Integer> changedWeeks(ProgramChanges changes, Map<Long, Map<Long, PlanTarget>> theirs,
                                      Map<Long, Map<Long, PlanTarget>> mine) {
        return changes.slots().stream()
                .filter(slot -> slot.row() != null && !slot.swappedByThem() && !slot.replaced())
                .filter(slot -> !theirs.getOrDefault(slot.source().getId(), Map.of())
                        .equals(bySourceStep(slot.row(), mine.getOrDefault(slot.row().getId(), Map.of()))))
                .map(slot -> slot.source().getWeek()).distinct().sorted().toList();
    }

    private static Map<Long, PlanTarget> bySourceStep(ProgramWorkout row, Map<Long, PlanTarget> plan) {
        Map<Long, PlanTarget> out = new HashMap<>();
        for (RoutineExercise step : row.getRoutine().getExercises()) {
            if (plan.containsKey(step.getId())) {
                // One the person added is no step of the source's, and never equals one.
                out.put(step.getSourceStepId() == null ? -step.getId() : step.getSourceStepId(), plan.get(step.getId()));
            }
        }
        return out;
    }
}
