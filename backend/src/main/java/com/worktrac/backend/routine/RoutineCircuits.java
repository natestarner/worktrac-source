package com.worktrac.backend.routine;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * A routine's circuits (V206): the one reader and writer of {@code routine_circuits} and of which circuit a
 * step is in. Pure, over the entities.
 *
 * <p>A Workout that is one plain group has no rows: {@code routines.rounds} already says it, and an app from
 * before circuits plays it right ({@link CircuitDto#isPlain}). With one circuit that has a name, or plays an
 * exercise at a time, {@code routines.rounds} and its rest repeat the circuit's, so such an app still plays
 * the rounds. With several they can't, so it is 1 and such an app plays every exercise once.
 */
final class RoutineCircuits {

    /** The most steps a routine with circuits plays, every round counted: what following along can carry. */
    static final int PLAYED_MAX = 500;

    private RoutineCircuits() {
    }

    /** The circuits that have steps, in order, and which one each Workout step is in. Empty for most routines. */
    record Placed(List<RoutineCircuit> circuits, Map<RoutineExercise, RoutineCircuit> byStep) {

        static final Placed NONE = new Placed(List.of(), Map.of());

        boolean isEmpty() {
            return circuits.isEmpty();
        }

        /** The step's circuit, or null in a warm-up or cool-down, or where the routine has no circuits. */
        RoutineCircuit of(RoutineExercise step) {
            return byStep.get(step);
        }

        /** Its circuit's place from 0, or null. */
        Integer indexOf(RoutineExercise step) {
            RoutineCircuit circuit = of(step);
            return circuit == null ? null : circuits.indexOf(circuit);
        }

        List<CircuitDto> toDtos() {
            return circuits.stream().map(CircuitDto::from).toList();
        }
    }

    /**
     * ⚠️ A Workout step with no circuit of its own is read as part of the one before it. A server from before
     * circuits, running beside this one or put back after it, adds steps with none (V207).
     */
    static Placed of(Routine routine) {
        if (routine.getCircuits().isEmpty()) {
            return Placed.NONE;
        }
        List<RoutineExercise> workout = routine.getExercises().stream()
                .filter(step -> RoutineExercise.MAIN.equals(step.getSection())).toList();
        RoutineCircuit before = workout.stream().map(RoutineExercise::getCircuit).filter(Objects::nonNull)
                .findFirst().orElse(routine.getCircuits().get(0));
        Map<RoutineExercise, RoutineCircuit> byStep = new IdentityHashMap<>();
        for (RoutineExercise step : workout) {
            before = step.getCircuit() == null ? before : step.getCircuit();
            byStep.put(step, before);
        }
        List<RoutineCircuit> used = routine.getCircuits().stream().filter(byStep::containsValue)
                .sorted(Comparator.comparingInt(RoutineCircuit::getSortOrder)).toList();
        return used.isEmpty() ? Placed.NONE : new Placed(used, byStep);
    }

    /** How many times each step plays. */
    static int roundsAt(Routine routine, Placed placed, RoutineExercise step) {
        if (!RoutineExercise.MAIN.equals(step.getSection())) {
            return 1;
        }
        RoutineCircuit circuit = placed.of(step);
        return circuit == null ? routine.getRounds() : circuit.getRounds();
    }

    /**
     * A save as it is to be written: its rows in play order (sections, then circuits), each saying which
     * circuit it is in.
     *
     * <p>⚠️ <b>An app from before circuits sends none, and its save must not flatten them.</b> So its rows
     * are given the circuits their steps are in: a step it moved stays in its circuit, one it added joins the
     * circuit of the step before it, and a circuit it left with no steps goes. It can still change the rounds
     * of a routine's only circuit, which {@code routines.rounds} showed it. Several circuits it could not see,
     * so the rounds it sends for them are not about anything, and neither is its list of each round's target
     * ({@link #showOldAppsOneRound}).
     */
    static RoutineRequest complete(Routine routine, RoutineRequest sent) {
        Placed placed = of(routine);
        if (sent.circuits() != null || placed.isEmpty()) {
            return sent.inPlayOrder();
        }
        List<RoutineExerciseRequest> rows = sent.exercises();
        RoutineExercise[] steps = match(routine.getExercises(), rows);
        boolean timed = sent.routineType() == null ? routine.isTimed() : Routine.TIMED.equals(sent.routineType());
        List<RoutineExerciseRequest> filled = new ArrayList<>();
        for (int i = 0; i < rows.size(); i++) {
            RoutineExerciseRequest row = rows.get(i);
            String section = row.section() != null ? row.section()
                    : steps[i] != null ? steps[i].getSection() : RoutineExercise.MAIN;
            RoutineExerciseRequest at = row.at(section, steps[i] == null ? null : placed.indexOf(steps[i]));
            boolean oneRoundShown = steps[i] != null && showOldAppsOneRound(timed, placed, steps[i]);
            filled.add(oneRoundShown ? at.withoutTargetSets() : at);
        }
        List<CircuitDto> circuits = placed.toDtos();
        if (circuits.size() == 1) {
            circuits = List.of(withRoundsOf(routine, circuits.get(0), sent));
        }
        return sent.with(filled, circuits).inPlayOrder();
    }

    /**
     * Whether an app from before circuits is shown one round of a step that plays more: a timed routine's step
     * in one of several circuits, for which {@code routines.rounds} is 1. That app cuts the step's targets to
     * the round it sees, so what it sends says nothing about the later ones and they are left as they are, as
     * for an app from before each round had its own (V176). A self-paced routine's it sends back whole.
     */
    static boolean showOldAppsOneRound(boolean timed, Placed placed, RoutineExercise step) {
        return timed && placed.circuits().size() > 1 && placed.of(step) != null;
    }

    // What an older app changed about the routine's one circuit, if anything: it was shown routines.rounds
    // and its rest, and sends them back as they were unless the person changed them.
    private static CircuitDto withRoundsOf(Routine routine, CircuitDto circuit, RoutineRequest sent) {
        int rounds = sent.rounds() == null || sent.rounds() == routine.getRounds() ? circuit.rounds() : sent.rounds();
        Integer rest = sent.roundRestSeconds() == null ? circuit.roundRestSeconds() : sent.roundRestSeconds();
        boolean untilReady = sent.roundRestUntilReady() == null ? circuit.roundRestUntilReady() : sent.roundRestUntilReady();
        return circuit.withRounds(rounds, rest != null && rest == 0 ? null : rest, untilReady);
    }

    /**
     * Which existing step each requested row is, or null for a new one: by its id first, so a row that names
     * its step is never beaten to it by an id-less row of the same exercise, then in order by exercise for
     * rows with no id. The rules are {@link RoutineService}'s keepSteps.
     */
    static RoutineExercise[] match(List<RoutineExercise> existing, List<RoutineExerciseRequest> rows) {
        Map<Long, RoutineExercise> unclaimed = new HashMap<>();
        existing.forEach(step -> unclaimed.put(step.getId(), step));
        RoutineExercise[] steps = new RoutineExercise[rows.size()];
        for (int i = 0; i < rows.size(); i++) {
            RoutineExercise step = rows.get(i).id() == null ? null : unclaimed.get(rows.get(i).id());
            if (step != null && step.getExercise().getId().equals(rows.get(i).exerciseId())) {
                steps[i] = step;
                unclaimed.remove(step.getId());
            }
        }
        for (int i = 0; i < rows.size(); i++) {
            Long exerciseId = rows.get(i).exerciseId();
            if (steps[i] == null && rows.get(i).id() == null) {
                steps[i] = existing.stream().filter(step -> unclaimed.containsKey(step.getId())
                        && step.getExercise().getId().equals(exerciseId)).findFirst().orElse(null);
                if (steps[i] != null) {
                    unclaimed.remove(steps[i].getId());
                }
            }
        }
        return steps;
    }

    /**
     * Writes a save's circuits, once its steps, sections and rounds are written; its rows and the steps are in
     * the same order. A request with none (null) is about a routine that has none ({@link #complete}).
     */
    static void write(Routine routine, RoutineRequest request) {
        if (request.circuits() == null) {
            return;
        }
        List<RoutineExercise> steps = routine.getExercises();
        List<Integer> used = request.exercises().stream().map(RoutineExerciseRequest::circuit)
                .filter(Objects::nonNull).distinct().sorted().toList();
        List<CircuitDto> circuits = used.stream().map(request.circuits()::get).toList();
        if (circuits.isEmpty() || circuits.size() == 1 && circuits.get(0).isPlain(routine.isTimed())) {
            clear(routine);
            circuits.forEach(only -> showOldApps(routine, only));
            return;
        }
        int played = 0;
        for (RoutineExerciseRequest row : request.exercises()) {
            played += row.circuit() == null ? 1 : request.circuits().get(row.circuit()).rounds();
        }
        if (played > PLAYED_MAX) {
            throw new IllegalArgumentException("That is " + played + " exercises to play in one go, counting every "
                    + "round. A routine can hold " + PLAYED_MAX + ".");
        }
        List<RoutineCircuit> rows = new ArrayList<>();
        for (CircuitDto circuit : circuits) {
            RoutineCircuit row = routine.getCircuits().stream()
                    .filter(c -> c.getId() != null && c.getId().equals(circuit.id()) && !rows.contains(c))
                    .findFirst().orElseGet(() -> new RoutineCircuit(routine));
            row.write(rows.size(), circuit);
            rows.add(row);
        }
        for (int i = 0; i < steps.size(); i++) {
            Integer at = request.exercises().get(i).circuit();
            steps.get(i).setCircuit(at == null ? null : rows.get(used.indexOf(at)));
        }
        replace(routine, rows);
        showOldApps(routine, circuits.size() == 1 ? circuits.get(0) : null);
    }

    /**
     * Gives {@code copy} the circuits of {@code source}, whose steps it already has at the same positions.
     *
     * @param linked whether the copy will be offered the source's changes: its circuits then remember which
     *               of the source's they are, and one already in the copy is kept
     */
    static void copyOnto(Routine source, Routine copy, boolean linked) {
        copy.setRounds(source.getRounds());
        copy.setRoundRestSeconds(source.getRoundRestSeconds());
        copy.setRoundRestUntilReady(source.isRoundRestUntilReady());
        Placed placed = of(source);
        if (placed.isEmpty()) {
            clear(copy);
            return;
        }
        List<RoutineCircuit> rows = new ArrayList<>();
        for (RoutineCircuit from : placed.circuits()) {
            RoutineCircuit row = copy.getCircuits().stream()
                    .filter(c -> linked && from.getId().equals(c.getSourceCircuitId()) && !rows.contains(c))
                    .findFirst().orElseGet(() -> new RoutineCircuit(copy));
            row.write(rows.size(), CircuitDto.from(from));
            row.setSourceCircuitId(linked ? from.getId() : null);
            rows.add(row);
        }
        for (int i = 0; i < copy.getExercises().size() && i < source.getExercises().size(); i++) {
            Integer at = placed.indexOf(source.getExercises().get(i));
            copy.getExercises().get(i).setCircuit(at == null ? null : rows.get(at));
        }
        replace(copy, rows);
    }

    private static void showOldApps(Routine routine, CircuitDto only) {
        routine.setRounds(only == null ? 1 : only.rounds());
        routine.setRoundRestSeconds(only == null ? null : only.roundRestSeconds());
        routine.setRoundRestUntilReady(only != null && only.roundRestUntilReady());
    }

    private static void clear(Routine routine) {
        routine.getExercises().forEach(step -> step.setCircuit(null));
        routine.getCircuits().clear();
    }

    // Kept rows stay in the collection: taking one out and putting it back would let orphanRemoval delete it.
    private static void replace(Routine routine, List<RoutineCircuit> rows) {
        routine.getCircuits().removeIf(row -> !rows.contains(row));
        for (RoutineCircuit row : rows) {
            if (!routine.getCircuits().contains(row)) {
                routine.getCircuits().add(row);
            }
        }
        routine.getCircuits().sort(Comparator.comparingInt(RoutineCircuit::getSortOrder));
    }
}
