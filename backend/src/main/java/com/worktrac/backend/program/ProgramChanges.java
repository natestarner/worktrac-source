package com.worktrac.backend.program;

import com.worktrac.backend.routine.Routine;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * A copy of a program against the one it was added from: which workout is which, and what an update would do.
 * Pure, so the list a person reads and the update they then accept come from one matching, as a routine's do
 * ({@code RoutineChanges}).
 *
 * <p>What is the person's own stays: a workout they put in, and one they swapped for a routine of their own.
 * Every other workout is matched by the one it was copied from.
 */
final class ProgramChanges {

    /** One of the source's workouts in the copy. {@code row} is null when the copy hasn't got it. */
    record Slot(ProgramWorkout source, ProgramWorkout row) {

        /** The person does something else here, and keeps doing it. */
        boolean swappedByThem() {
            return row != null && isTheirs(row.getRoutine());
        }

        boolean replaced() {
            return row != null && !swappedByThem()
                    && !Objects.equals(row.getRoutine().getSourceRoutineId(), source.getRoutine().getId());
        }
    }

    /** Not one that came with the program: from their Routines list, or the program's own copy of one from there. */
    static boolean isTheirs(Routine routine) {
        return routine.getProgramId() == null || routine.getSourceVersion() == null;
    }

    private final Program copy;
    private final Program source;
    private final List<Slot> slots;
    // The copy's own routine for each of the source's, by the source's id.
    private final Map<Long, Routine> own;

    private ProgramChanges(Program copy, Program source, List<Slot> slots, Map<Long, Routine> own) {
        this.copy = copy;
        this.source = source;
        this.slots = slots;
        this.own = own;
    }

    /** @param living the routines that live in the copy */
    static ProgramChanges between(Program copy, Program source, List<Routine> living) {
        Map<Long, ProgramWorkout> bySource = new HashMap<>();
        for (ProgramWorkout row : copy.getWorkouts()) {
            if (row.getSourceWorkoutId() != null) {
                bySource.putIfAbsent(row.getSourceWorkoutId(), row);
            }
        }
        return new ProgramChanges(copy, source,
                source.getWorkouts().stream().map(theirs -> new Slot(theirs, bySource.get(theirs.getId()))).toList(),
                living.stream().filter(routine -> !isTheirs(routine))
                        .collect(Collectors.toMap(Routine::getSourceRoutineId, Function.identity(), (a, b) -> a)));
    }

    List<Slot> slots() {
        return slots;
    }

    /** The copy's own routine made from this one of the source's, or null when the copy has none. */
    Routine ownFor(Routine theirs) {
        return own.get(theirs.getId());
    }

    /** The workouts that came from the source and aren't in it anymore. */
    List<ProgramWorkout> removed() {
        Set<ProgramWorkout> matched = slots.stream().map(Slot::row).filter(Objects::nonNull).collect(Collectors.toSet());
        return copy.getWorkouts().stream()
                .filter(row -> row.getSourceWorkoutId() != null && !matched.contains(row)).toList();
    }

    /**
     * The source's routines that have changed since the copy's were made or last updated, each with the
     * copy's. One nobody changed is left as it is, with whatever the person has done to theirs.
     */
    Map<Routine, Routine> changedRoutines() {
        Map<Routine, Routine> out = new LinkedHashMap<>();
        for (Slot slot : slots) {
            Routine theirs = slot.source().getRoutine();
            Routine mine = slot.swappedByThem() ? null : ownFor(theirs);
            if (mine != null && mine.getSourceVersion() != null && theirs.getVersion() > mine.getSourceVersion()) {
                out.put(theirs, mine);
            }
        }
        return out;
    }

    /** The creator's name for it, unless the person has changed the copy (RoutineChanges#nameAfter). */
    String nameAfter() {
        return copy.isEditedSinceCopy() ? copy.getName() : source.getName();
    }

    String noteAfter() {
        return copy.isEditedSinceCopy() ? copy.getNote() : source.getNote();
    }

    /**
     * Each week's name and note: the creator's, unless the person has changed the copy. Theirs then stay, and
     * only the weeks past their last one take the creator's.
     */
    Map<Integer, ProgramWeek> weeksAfter() {
        if (!copy.isEditedSinceCopy()) {
            return Map.copyOf(source.getWeeks());
        }
        int last = copy.getWorkouts().stream().mapToInt(ProgramWorkout::getWeek).max().orElse(0);
        Map<Integer, ProgramWeek> out = new HashMap<>(copy.getWeeks());
        source.getWeeks().forEach((week, text) -> {
            if (week > last) {
                out.put(week, text);
            }
        });
        return out;
    }

    /** The weeks called or told something else, in order. */
    List<Integer> renamedWeeks() {
        Map<Integer, ProgramWeek> after = weeksAfter();
        return Stream.concat(after.keySet().stream(), copy.getWeeks().keySet().stream()).distinct().sorted()
                .filter(week -> !Objects.equals(after.get(week), copy.getWeeks().get(week))).toList();
    }

    /** The weeks whose own workouts come in another order, those that moved to or from it aside. */
    Set<Integer> reorderedWeeks() {
        Map<Integer, List<Integer>> before = new HashMap<>();
        for (Slot slot : slots) {
            if (slot.row() != null && slot.row().getWeek() == slot.source().getWeek()) {
                before.computeIfAbsent(slot.source().getWeek(), week -> new ArrayList<>()).add(slot.row().getPosition());
            }
        }
        Set<Integer> out = new HashSet<>();
        before.forEach((week, places) -> {
            if (!places.equals(places.stream().sorted().toList())) {
                out.add(week);
            }
        });
        return out;
    }
}
