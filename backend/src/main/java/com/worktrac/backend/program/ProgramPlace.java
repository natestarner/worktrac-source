package com.worktrac.backend.program;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/**
 * How far somebody has got through a program, asked only when workouts are put into one that people are
 * already doing. What is next is still the app's to say (programPlan.js): this only finds the new workouts
 * that are behind them, so each can be written down as skipped.
 */
final class ProgramPlace {

    /** A new workout this person was already past, the {@code lap}th time around. */
    record Behind(ProgramWorkout workout, int lap) {
    }

    private record Slot(int lap, long workoutId) {
    }

    private ProgramPlace() {
    }

    /**
     * @param workouts the program as it is now, in order
     * @param entries  what one person did in it, oldest first
     * @param before   the ids of the workouts it had before
     */
    static List<Behind> behind(List<ProgramWorkout> workouts, List<ProgramEntry> entries, Set<Long> before) {
        Map<Long, Integer> placeOf = IntStream.range(0, workouts.size()).boxed()
                .collect(Collectors.toMap(i -> workouts.get(i).getId(), Function.identity()));
        int size = workouts.size();
        // Counted in workouts from the first of the first time around.
        int from = 0;
        Set<Slot> held = new HashSet<>();
        for (ProgramEntry entry : entries) {
            Slot slot = entry.getProgramWorkoutId() == null ? null : new Slot(entry.getLap(), entry.getProgramWorkoutId());
            switch (entry.getKind()) {
                case ProgramEntry.GO_TO -> {
                    int week = entry.getWeek();
                    from = (entry.getLap() - 1) * size
                            + (int) workouts.stream().filter(workout -> workout.getWeek() < week).count();
                    int start = from;
                    held.removeIf(s -> reached(s, placeOf, size) > start);
                }
                case ProgramEntry.UNDONE -> held.remove(slot);
                default -> held.add(slot);
            }
        }
        int furthest = held.stream().mapToInt(slot -> reached(slot, placeOf, size)).max().orElse(0);
        List<Behind> out = new ArrayList<>();
        for (int at = from; at < furthest; at++) {
            ProgramWorkout workout = workouts.get(at % size);
            if (!before.contains(workout.getId())) {
                out.add(new Behind(workout, at / size + 1));
            }
        }
        return out;
    }

    // The place just after a workout, or nothing for one the program no longer has.
    private static int reached(Slot slot, Map<Long, Integer> placeOf, int size) {
        Integer place = placeOf.get(slot.workoutId());
        return place == null ? 0 : (slot.lap() - 1) * size + place + 1;
    }
}
