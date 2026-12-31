package com.worktrac.backend.routine;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * The complete description of a routine — every exercise, in order, with whatever is prescribed.
 *
 * <p>{@code exercises} is ordered: it defines both which exercises belong to the routine and the
 * order stepping through it walks them in.
 *
 * <p>The targets on each row are the targets of the PERSON in the path (phase 2a,
 * {@code routine_step_targets}): saving a routine from Max's list writes Max's own targets and
 * nobody else's.
 *
 * <p>⚠️ It was {@code List<Long> exerciseIds} until targets existed. {@code update} rebuilds the
 * routine from this request, so a shape that could not carry a target would have wiped every target
 * on a routine whenever it was renamed or reordered. <b>This request is the whole truth: a client
 * that reads targets must send them back.</b>
 */
public record RoutineRequest(
        @NotBlank @Size(max = 200, message = "must be 200 characters or fewer") String name,
        @NotEmpty @Size(max = 100, message = "cannot hold more than 100 exercises")
        List<@Valid RoutineExerciseRequest> exercises,
        // The Family switch (phase 2a). Null means "leave it as it is", which is what every build from
        // before family routines sends: an older build saving a routine never turns Family off (the
        // plan's "the server keeps ... what it doesn't send"). A new routine with null is not Family.
        Boolean family,
        // What kind of routine (phase 3): "standard" or "timed". Null is what every build from before
        // timed routines sends, and means "an older build": the server keeps the routine's type AND the
        // step settings of every step it keeps (the plan's "Older app builds", the idea from closed PR
        // 679). A new routine with null is standard. A request WITH a type is the whole truth about the
        // steps' settings, like it is about their targets.
        @Pattern(regexp = "standard|timed", message = "must be standard or timed") String routineType,
        // Rounds and the rest between them (V147). Each null means "leave it as it is", which is what
        // every build from before rounds sends. The bounds are the builder's stepper and time wheel.
        @Min(value = 1, message = "must be 1 or more")
        @Max(value = 10, message = "must be 10 or fewer") Integer rounds,
        @Min(value = 0, message = "must be 0 or more")
        @Max(value = 3599, message = "must be 59:59 or less") Integer roundRestSeconds,
        Boolean roundRestUntilReady,
        // The household's tags on the routine (V203), by name, as an exercise's are sent
        // (ExerciseTagsRequest, whose limits these are). The whole list: [] takes them all off. Null means
        // "leave them as they are", which is what every build from before tags sends.
        @Size(max = 50, message = "cannot have more than 50 tags")
        List<@Size(max = 100, message = "must be 100 characters or fewer") String> tags,
        // Huddle's suggested workout type taken off (V204). Null leaves it as it is.
        Boolean suggestedTagOff,
        // The Workout's circuits in order (V206); each row says which one it is in. Null is a build from
        // before them, and the server keeps the routine's (RoutineCircuits#complete). Empty is none: the
        // Workout is one group and `rounds` above repeats it. With any, `rounds` and its rest are ignored.
        @Size(max = CircuitDto.MAX, message = CircuitDto.MAX_MESSAGE) List<@NotNull @Valid CircuitDto> circuits) {

    /** Whether the rows' step settings are to be written: only a build that knows about them sends a type. */
    public boolean sendsStepSettings() {
        return routineType != null;
    }

    /** Whether the rows' sections are to be written: only a build that knows about rounds sends them. */
    public boolean sendsSections() {
        return exercises.stream().anyMatch(row -> row.section() != null);
    }

    /**
     * This request with its rows in the order they play: warm-up, Workout, cool-down, and inside the Workout
     * circuit by circuit, keeping their order within each. The server keeps that order whatever the client
     * sends. Everything after reads the rows by position (steps, settings, targets), so they all read this copy.
     *
     * <p>A Workout row that names no circuit, or one that isn't there, is in the circuit of the row before it.
     */
    RoutineRequest inPlayOrder() {
        boolean inCircuits = circuits != null && !circuits.isEmpty();
        if (!sendsSections() && !inCircuits) {
            return this;
        }
        List<RoutineExerciseRequest> sorted = exercises.stream()
                .sorted(Comparator.comparingInt(row -> RoutineExercise.sectionRank(row.section())))
                .toList();
        if (inCircuits) {
            Integer before = sorted.stream().filter(this::namesCircuit).map(RoutineExerciseRequest::circuit)
                    .findFirst().orElse(0);
            List<RoutineExerciseRequest> placed = new ArrayList<>();
            for (RoutineExerciseRequest row : sorted) {
                if (RoutineExercise.sectionRank(row.section()) != RoutineExercise.sectionRank(RoutineExercise.MAIN)) {
                    placed.add(row.at(row.section(), null));
                } else {
                    before = namesCircuit(row) ? row.circuit() : before;
                    placed.add(row.at(RoutineExercise.MAIN, before));
                }
            }
            sorted = placed.stream()
                    .sorted(Comparator.comparingInt((RoutineExerciseRequest row) -> RoutineExercise.sectionRank(row.section()))
                            .thenComparingInt(row -> row.circuit() == null ? 0 : row.circuit()))
                    .toList();
        }
        return with(sorted, circuits);
    }

    private boolean namesCircuit(RoutineExerciseRequest row) {
        return RoutineExercise.sectionRank(row.section()) == RoutineExercise.sectionRank(RoutineExercise.MAIN)
                && row.circuit() != null && row.circuit() < circuits.size();
    }

    RoutineRequest with(List<RoutineExerciseRequest> newExercises, List<CircuitDto> newCircuits) {
        return new RoutineRequest(name, newExercises, family, routineType, rounds, roundRestSeconds,
                roundRestUntilReady, tags, suggestedTagOff, newCircuits);
    }

    /** The same, with nothing to say about Family: inside a program, that is the program's. */
    RoutineRequest withoutFamily() {
        return new RoutineRequest(name, exercises, null, routineType, rounds, roundRestSeconds,
                roundRestUntilReady, tags, suggestedTagOff, circuits);
    }

    /** The ids alone, in order — what exercise resolution and favouriting need. */
    public List<Long> exerciseIds() {
        return exercises.stream().map(RoutineExerciseRequest::exerciseId).toList();
    }
}
