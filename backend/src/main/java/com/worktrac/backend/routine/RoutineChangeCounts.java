package com.worktrac.backend.routine;

import java.util.List;
import java.util.Map;

/**
 * How much an update changes one routine of a program: its exercises added, taken out, changed or only moved.
 * {@code other}: something about the routine itself changes too, such as its name or its rounds.
 */
public record RoutineChangeCounts(int added, int removed, int changed, int moved, boolean other) {

    static RoutineChangeCounts of(RoutineChanges changes) {
        List<String> kinds = changes.steps(Map.of(), Map.of()).stream().map(RoutineUpdateDto.Step::kind).toList();
        return new RoutineChangeCounts(count(kinds, RoutineUpdateDto.ADDED), count(kinds, RoutineUpdateDto.REMOVED),
                count(kinds, RoutineUpdateDto.CHANGED), count(kinds, RoutineUpdateDto.MOVED),
                !changes.routineDetails().isEmpty() || !shape(changes.circuitsNow()).equals(shape(changes.circuitsThen())));
    }

    // Without which was which: only whether they come out the same.
    private static List<RoutineUpdateDto.Circuit> shape(List<RoutineUpdateDto.Circuit> circuits) {
        return circuits.stream()
                .map(c -> new RoutineUpdateDto.Circuit(null, c.circuit(), c.exercises(), null)).toList();
    }

    private static int count(List<String> kinds, String kind) {
        return (int) kinds.stream().filter(kind::equals).count();
    }
}
