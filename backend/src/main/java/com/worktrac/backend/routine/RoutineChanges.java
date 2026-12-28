package com.worktrac.backend.routine;

import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.exercise.ExerciseComparison;
import com.worktrac.backend.routine.RoutineUpdateDto.Detail;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

/**
 * A copy against the routine it was made from: which steps are the same step, and what differs. Pure, so
 * the change list a person reads and the update they then accept come from one matching.
 */
final class RoutineChanges {

    private final Routine copy;
    private final Routine source;
    // By the source's position: the copy's step for it, or null for a new one.
    private final List<RoutineExercise> kept;
    private final RoutineCircuits.Placed copyCircuits;
    private final RoutineCircuits.Placed sourceCircuits;
    private final boolean targets;
    private final ExerciseComparison exercises;

    private RoutineChanges(Routine copy, Routine source, List<RoutineExercise> kept, boolean targets,
                           ExerciseComparison exercises) {
        this.exercises = exercises;
        this.targets = targets;
        this.copy = copy;
        this.source = source;
        this.kept = kept;
        this.copyCircuits = RoutineCircuits.of(copy);
        this.sourceCircuits = RoutineCircuits.of(source);
    }

    /**
     * A copy's step is matched by the source step it was added from. A source step with none left (the
     * person removed it and added the exercise back, or the creator did) takes a copy step that belongs
     * to no current source step and has the same exercise, so its weights are kept.
     *
     * @param targets   whether the link shows the plan's sets and reps (V226), and so what changed in them
     * @param exercises both routines' exercises, compared: which is which, and what changed in the person's
     */
    static RoutineChanges between(Routine copy, Routine source, boolean targets, ExerciseComparison exercises) {
        Set<Long> sourceStepIds = new HashSet<>();
        source.getExercises().forEach(step -> sourceStepIds.add(step.getId()));
        Map<Long, RoutineExercise> bySourceStep = new HashMap<>();
        List<RoutineExercise> unclaimed = new ArrayList<>();
        for (RoutineExercise step : copy.getExercises()) {
            Long from = step.getSourceStepId();
            if (from == null || !sourceStepIds.contains(from) || bySourceStep.putIfAbsent(from, step) != null) {
                unclaimed.add(step);
            }
        }
        List<RoutineExercise> kept = new ArrayList<>();
        for (RoutineExercise sourceStep : source.getExercises()) {
            RoutineExercise match = bySourceStep.get(sourceStep.getId());
            if (match == null) {
                match = unclaimed.stream()
                        .filter(step -> exercises.same(step.getExercise(), sourceStep.getExercise()))
                        .findFirst().orElse(null);
                unclaimed.remove(match);
            }
            kept.add(match);
        }
        return new RoutineChanges(copy, source, kept, targets, exercises);
    }

    /** The person's exercise and the source's it is theirs for. */
    record SharedExercise(Exercise mine, Exercise theirs) {
    }

    /** The person's exercise for each of the source's that the copy already has, as a step or as an alternative of one. */
    Collection<SharedExercise> keptExercises() {
        Map<Long, SharedExercise> out = new LinkedHashMap<>();
        for (int i = 0; i < kept.size(); i++) {
            if (kept.get(i) != null) {
                Exercise theirs = source.getExercises().get(i).getExercise();
                out.putIfAbsent(theirs.getId(), new SharedExercise(kept.get(i).getExercise(), theirs));
            }
        }
        for (int i = 0; i < kept.size(); i++) {
            if (kept.get(i) != null) {
                for (RoutineStepAlternative alternative : source.getExercises().get(i).getAlternatives()) {
                    Exercise theirs = alternative.getExercise();
                    alternativeFor(kept.get(i), theirs).ifPresent(mine ->
                            out.putIfAbsent(theirs.getId(), new SharedExercise(mine.getExercise(), theirs)));
                }
            }
        }
        return out.values();
    }

    private Optional<RoutineStepAlternative> alternativeFor(RoutineExercise step, Exercise theirs) {
        return step.getAlternatives().stream().filter(mine -> exercises.same(mine.getExercise(), theirs)).findFirst();
    }

    /** The copy's step for the source's step at this position, or null when it is new to the copy. */
    RoutineExercise keptAt(int position) {
        return kept.get(position);
    }

    List<RoutineExercise> removed() {
        Set<RoutineExercise> staying = new HashSet<>(kept);
        return copy.getExercises().stream().filter(step -> !staying.contains(step)).toList();
    }

    /**
     * The name an update gives the copy: the creator's, unless the person has changed the copy. Whether
     * the name was one of their changes isn't recorded, so on an edited copy it is taken to be theirs.
     */
    String nameAfter() {
        return copy.isEditedSinceCopy() ? copy.getName() : source.getName();
    }

    /** What changes about the routine itself. Rounds only where they are played: a timed routine. */
    List<Detail> routineDetails() {
        List<Detail> out = new ArrayList<>();
        add(out, "name", copy.getName(), nameAfter());
        add(out, "type", copy.getRoutineType(), source.getRoutineType());
        // With circuits on either side the rounds are theirs to say (circuitsNow, circuitsThen).
        if (source.isTimed() && !anyCircuits()) {
            int rounds = copy.isTimed() ? copy.getRounds() : 1;
            add(out, "rounds", String.valueOf(rounds), String.valueOf(source.getRounds()));
            if (source.getRounds() > 1) {
                add(out, "roundRest", rounds > 1 ? roundRest(copy) : null, roundRest(source));
            }
        }
        return out;
    }

    private boolean anyCircuits() {
        return !copyCircuits.isEmpty() || !sourceCircuits.isEmpty();
    }

    List<RoutineUpdateDto.Circuit> circuitsNow() {
        return anyCircuits() ? circuits(copy, copyCircuits, null) : List.of();
    }

    List<RoutineUpdateDto.Circuit> circuitsThen() {
        return anyCircuits() ? circuits(source, sourceCircuits, copyCircuits) : List.of();
    }

    private static List<RoutineUpdateDto.Circuit> circuits(Routine routine, RoutineCircuits.Placed placed,
                                                           RoutineCircuits.Placed before) {
        List<RoutineExercise> workout = routine.getExercises().stream()
                .filter(step -> RoutineExercise.MAIN.equals(step.getSection())).toList();
        if (placed.isEmpty()) {
            CircuitDto whole = new CircuitDto(null, null, routine.getRounds(), false, routine.getRoundRestSeconds(),
                    routine.isRoundRestUntilReady(), null, false);
            return workout.isEmpty() ? List.of() : List.of(circuit(before == null ? null : 0, whole, workout));
        }
        List<RoutineUpdateDto.Circuit> out = new ArrayList<>();
        for (RoutineCircuit circuit : placed.circuits()) {
            out.add(circuit(before == null ? null : wasAt(circuit, before, out.isEmpty()),
                    CircuitDto.from(circuit).withId(null),
                    workout.stream().filter(step -> placed.of(step) == circuit).toList()));
        }
        return out;
    }

    // Which of the copy's circuits one of the source's is. A copy with none is one group, which the source's
    // first circuit grew out of.
    private static Integer wasAt(RoutineCircuit circuit, RoutineCircuits.Placed before, boolean first) {
        if (before.isEmpty()) {
            return first ? 0 : null;
        }
        for (int i = 0; i < before.circuits().size(); i++) {
            if (circuit.getId().equals(before.circuits().get(i).getSourceCircuitId())) {
                return i;
            }
        }
        return null;
    }

    private static RoutineUpdateDto.Circuit circuit(Integer was, CircuitDto circuit, List<RoutineExercise> steps) {
        return new RoutineUpdateDto.Circuit(was, circuit, steps.size(), steps.get(0).getExercise().getName());
    }

    /**
     * Added, changed and moved steps in the order they will play, then removed ones. {@code imageKeys}
     * holds both routines' exercises, {@code chosen} the exercise the copy's person does at a step of it.
     */
    List<RoutineUpdateDto.Step> steps(Map<Long, String> imageKeys, Map<Long, Exercise> chosen) {
        List<RoutineUpdateDto.Step> out = new ArrayList<>();
        Set<Integer> moved = moved();
        // What changed in an exercise is said once, on the first step that has it.
        Set<Long> told = new HashSet<>();
        for (int i = 0; i < kept.size(); i++) {
            RoutineExercise to = source.getExercises().get(i);
            RoutineExercise from = kept.get(i);
            List<Detail> details = stepDetails(from, to, from == null ? null : chosen.get(from.getId()));
            if (from != null) {
                exerciseDetails(details, from, to, told);
            }
            String kind = from == null ? RoutineUpdateDto.ADDED
                    : !details.isEmpty() ? RoutineUpdateDto.CHANGED
                    : moved.contains(i) ? RoutineUpdateDto.MOVED : null;
            // A step that both changed and moved says so in its details.
            if (RoutineUpdateDto.CHANGED.equals(kind) && moved.contains(i)) {
                add(details, "position", String.valueOf(oldIndex(i) + 1), String.valueOf(i + 1));
            }
            if (kind != null) {
                out.add(step(kind, from == null ? to : from, i + 1, details, imageKeys));
            }
        }
        removed().forEach(step -> out.add(step(RoutineUpdateDto.REMOVED, step, null, List.of(), imageKeys)));
        return out;
    }

    private static RoutineUpdateDto.Step step(String kind, RoutineExercise step, Integer position,
                                              List<Detail> details, Map<Long, String> imageKeys) {
        Exercise exercise = step.getExercise();
        return new RoutineUpdateDto.Step(kind, exercise.getName(), imageKeys.get(exercise.getId()), position, details);
    }

    // Times, rests and sections are shown only where they are played: on a timed routine. A copy that
    // was not timed until now has none to compare, so the "type" line says it for every step at once.
    private List<Detail> stepDetails(RoutineExercise from, RoutineExercise to, Exercise theirs) {
        List<Detail> out = new ArrayList<>();
        StepSettings now = from == null ? StepSettings.NONE : from.getSettings();
        StepSettings then = to.getSettings();
        if (source.isTimed() && (from == null || copy.isTimed())) {
            add(out, "section", from == null ? RoutineExercise.MAIN : from.getSection(), to.getSection());
            add(out, "time", from == null ? null : time(now), time(then));
            add(out, "rest", number(now.restAfterSeconds()), number(then.restAfterSeconds()));
        }
        if (targets) {
            add(out, RoutineUpdateDto.TARGETS, from == null ? null : PlanTarget.text(from.getPlan(), source.isTimed()),
                    PlanTarget.text(to.getPlan(), source.isTimed()));
        }
        Integer circuit = sourceCircuits.indexOf(to);
        if (from != null && circuit != null) {
            Integer before = Objects.requireNonNullElse(copyCircuits.indexOf(from), 0);
            Integer was = wasAt(sourceCircuits.of(to), copyCircuits, circuit == 0);
            // A circuit new to the copy says so itself; the steps in it needn't each.
            if (was != null && !was.equals(before)) {
                // Not add(): circuit 0 of the copy and circuit 0 of the source can be two different circuits.
                out.add(new Detail(RoutineUpdateDto.CIRCUIT, String.valueOf(before), String.valueOf(circuit)));
            }
        }
        add(out, "note", now.note(), then.note());
        alternatives(out, from, to, theirs);
        return out;
    }

    // The exercise's own video, picture, muscles and type, which follow its creator's (ExerciseComparison), and the
    // same of each alternative both have. An alternative's says whose it is.
    private void exerciseDetails(List<Detail> out, RoutineExercise from, RoutineExercise to, Set<Long> told) {
        if (told.add(to.getExercise().getId())) {
            exercises.changes(from.getExercise(), to.getExercise())
                    .forEach(change -> out.add(new Detail(change.part(), change.from(), change.to())));
        }
        for (RoutineStepAlternative then : to.getAlternatives()) {
            alternativeFor(from, then.getExercise()).filter(mine -> told.add(then.getExercise().getId()))
                    .ifPresent(mine -> exercises.changes(mine.getExercise(), then.getExercise())
                            .forEach(change -> out.add(new Detail(RoutineUpdateDto.ALTERNATIVE_EXERCISE,
                                    mine.getExercise().getName(), change.part()))));
        }
    }

    // One line for each alternative added, taken off, or given another note. One taken off that the person
    // does stays theirs (RoutineChoices), and is a field of its own so the app can say so.
    private void alternatives(List<Detail> out, RoutineExercise from, RoutineExercise to, Exercise theirs) {
        List<RoutineStepAlternative> now = from == null ? List.of() : from.getAlternatives();
        for (RoutineStepAlternative then : to.getAlternatives()) {
            RoutineStepAlternative same = now.stream()
                    .filter(a -> exercises.same(a.getExercise(), then.getExercise())).findFirst().orElse(null);
            String name = then.getExercise().getName();
            if (same == null) {
                out.add(new Detail(RoutineUpdateDto.ALTERNATIVE, null, name));
            } else if (!Objects.equals(same.getNote(), then.getNote())) {
                out.add(new Detail(RoutineUpdateDto.ALTERNATIVE_NOTE, name, then.getNote()));
            }
        }
        for (RoutineStepAlternative gone : now) {
            if (to.getAlternatives().stream().noneMatch(a -> exercises.same(gone.getExercise(), a.getExercise()))) {
                boolean kept = theirs != null && theirs.getId().equals(gone.getExercise().getId());
                out.add(new Detail(kept ? RoutineUpdateDto.ALTERNATIVE_KEPT : RoutineUpdateDto.ALTERNATIVE,
                        gone.getExercise().getName(), null));
            }
        }
    }

    private static String time(StepSettings settings) {
        return StepSettings.COUNTDOWN.equals(settings.stepMode()) && settings.durationSeconds() != null
                ? String.valueOf(settings.durationSeconds()) : StepSettings.UNTIL_DONE;
    }

    private static String roundRest(Routine routine) {
        return routine.isRoundRestUntilReady() ? "until_ready" : number(routine.getRoundRestSeconds());
    }

    private static String number(Integer value) {
        return value == null ? null : String.valueOf(value);
    }

    private static void add(List<Detail> out, String field, String from, String to) {
        if (!Objects.equals(from, to)) {
            out.add(new Detail(field, from, to));
        }
    }

    // The fewest kept steps that have to move to turn the copy's order into the source's: those outside
    // the longest run already in order. Dragging one step to the top is one move, not everyone else's.
    private Set<Integer> moved() {
        List<Integer> positions = new ArrayList<>();
        for (int i = 0; i < kept.size(); i++) {
            if (kept.get(i) != null) {
                positions.add(i);
            }
        }
        int n = positions.size();
        int[] length = new int[n];
        int[] previous = new int[n];
        Arrays.fill(previous, -1);
        int last = -1;
        for (int i = 0; i < n; i++) {
            length[i] = 1;
            for (int j = 0; j < i; j++) {
                if (oldIndex(positions.get(j)) < oldIndex(positions.get(i)) && length[j] + 1 > length[i]) {
                    length[i] = length[j] + 1;
                    previous[i] = j;
                }
            }
            if (last < 0 || length[i] >= length[last]) {
                last = i;
            }
        }
        Set<Integer> moved = new HashSet<>(positions);
        for (int i = last; i >= 0; i = previous[i]) {
            moved.remove(positions.get(i));
        }
        return moved;
    }

    private int oldIndex(int position) {
        return copy.getExercises().indexOf(kept.get(position));
    }
}
