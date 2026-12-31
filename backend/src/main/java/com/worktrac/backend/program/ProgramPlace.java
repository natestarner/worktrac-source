package com.worktrac.backend.program;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;

/**
 * How far somebody has got through a program, asked only when one that people are already doing is changed. What is
 * next is still the app's to say (programPlan.js): this only finds the new workouts that are behind them, so each can
 * be written down as skipped, and where they are once its weeks have other numbers.
 */
final class ProgramPlace {

    /** A new workout this person was already past, the {@code lap}th time around. */
    record Behind(ProgramWorkout workout, int lap) {
    }

    record Slot(int lap, long workoutId) {
    }

    /** Which week each workout is in, how many weeks there are, and how often they are done. */
    record Layout(Map<Long, Integer> weekOf, int weeks, int timesAround) {

        static Layout of(Program program) {
            Map<Long, Integer> weekOf = new LinkedHashMap<>();
            program.getWorkouts().forEach(workout -> weekOf.put(workout.getId(), workout.getWeek()));
            return new Layout(weekOf, weekOf.values().stream().mapToInt(Integer::intValue).max().orElse(1),
                    program.getTimesAround());
        }

        /** Whether a workout has been taken out, or is in another week, in {@code now}. */
        boolean movedIn(Layout now) {
            return weekOf.entrySet().stream().anyMatch(was -> !was.getValue().equals(now.weekOf.get(was.getKey())));
        }

        private int placeOf(int lap, int week) {
            return (lap - 1) * weeks + week;
        }

        // As programPlan.js has it: a workout since taken out counts from the start of its time around.
        private int placeOf(Slot slot) {
            return placeOf(slot.lap(), weekOf.getOrDefault(slot.workoutId(), 1));
        }

        private Stream<Integer> weeksIn(Layout now, int week) {
            return weekOf.entrySet().stream().filter(was -> was.getValue() == week)
                    .map(was -> now.weekOf.get(was.getKey())).filter(Objects::nonNull);
        }

        /**
         * Where a week is in {@code now}: where most of its workouts are. With none of them left, whatever comes after
         * the week before it, which is also right for a week whose workouts were all replaced.
         */
        private int weekIn(Layout now, int week) {
            Map<Integer, Long> held = weeksIn(now, week).collect(Collectors.groupingBy(Function.identity(), Collectors.counting()));
            if (!held.isEmpty()) {
                long most = Collections.max(held.values());
                return held.entrySet().stream().filter(each -> each.getValue() == most).mapToInt(Map.Entry::getKey).min().getAsInt();
            }
            int after = 1 + IntStream.range(1, week).flatMap(w -> weeksIn(now, w).mapToInt(Integer::intValue)).max().orElse(0);
            return IntStream.rangeClosed(week + 1, weeks).flatMap(w -> weeksIn(now, w).mapToInt(Integer::intValue))
                    .limit(1).map(next -> Math.min(next, after)).findFirst().orElse(after);
        }

        private int placeIn(Layout now, int place) {
            return now.placeOf((place - 1) / weeks + 1, weekIn(now, (place - 1) % weeks + 1));
        }
    }

    /**
     * Where somebody carries on once the weeks have moved, and what their last jump had made them forget.
     *
     * @param jump the last jump, whose week changes
     */
    record Kept(ProgramEntry jump, int lap, int week, List<Slot> forgotten) {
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
                    from = startOf(workouts, entry);
                    int start = from;
                    held.removeIf(s -> reached(s, placeOf, size) > start);
                }
                case ProgramEntry.CARRY_ON -> from = startOf(workouts, entry);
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

    // The first workout of the week a jump goes to.
    private static int startOf(List<ProgramWorkout> workouts, ProgramEntry jump) {
        return (jump.getLap() - 1) * workouts.size()
                + (int) workouts.stream().filter(workout -> workout.getWeek() < jump.getWeek()).count();
    }

    /**
     * An edit gives weeks other numbers, and a jump is a number: read against the new weeks it would lead somewhere
     * else, forget what they had done, or bring back what they had started over. So the week they are in is found
     * again, and what their jumps had forgotten is written down, once. Null for somebody who never jumped: theirs is
     * read off the workouts alone.
     *
     * @param entries what one person did, oldest first
     */
    static Kept keep(Layout before, Layout now, List<ProgramEntry> entries) {
        ProgramEntry jump = null;
        int from = 1;
        Set<Slot> standing = new HashSet<>();
        Set<Slot> ever = new LinkedHashSet<>();
        for (ProgramEntry entry : entries) {
            if (entry.isJump()) {
                jump = entry;
                from = before.placeOf(entry.getLap(), entry.getWeek());
                if (ProgramEntry.GO_TO.equals(entry.getKind())) {
                    int start = from;
                    standing.removeIf(slot -> before.placeOf(slot) >= start);
                }
                continue;
            }
            Slot slot = new Slot(entry.getLap(), entry.getProgramWorkoutId());
            if (ProgramEntry.UNDONE.equals(entry.getKind())) {
                standing.remove(slot);
                ever.remove(slot);
            } else {
                standing.add(slot);
                ever.add(slot);
            }
        }
        if (jump == null) {
            return null;
        }
        ever.removeAll(standing);
        int place = before.placeIn(now, from);
        // Weeks later than the one they jumped to, theirs can have moved in front of it.
        for (int at = from; at <= before.weeks * before.timesAround; at++) {
            int lap = (at - 1) / before.weeks + 1;
            int week = (at - 1) % before.weeks + 1;
            if (before.weekOf.entrySet().stream()
                    .anyMatch(each -> each.getValue() == week && !standing.contains(new Slot(lap, each.getKey())))) {
                place = Math.min(place, before.placeIn(now, at));
                break;
            }
        }
        return new Kept(jump, (place - 1) / now.weeks + 1, (place - 1) % now.weeks + 1, List.copyOf(ever));
    }

    // The place just after a workout, or nothing for one the program no longer has.
    private static int reached(Slot slot, Map<Long, Integer> placeOf, int size) {
        Integer place = placeOf.get(slot.workoutId());
        return place == null ? 0 : (slot.lap() - 1) * size + place + 1;
    }
}
