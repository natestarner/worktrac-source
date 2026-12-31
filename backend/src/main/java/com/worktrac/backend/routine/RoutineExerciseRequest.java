package com.worktrac.backend.routine;

import com.worktrac.backend.common.WeightLimits;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * One exercise in a routine, with an optional prescribed target.
 *
 * <p>⚠️ This replaced a bare {@code Long} in {@code RoutineRequest}, and the reason is data loss
 * rather than expressiveness. {@code update} clears a routine's exercises and rebuilds them from the
 * request, so a request that could not express a target would destroy every target on the routine
 * each time a trainer renamed it or reordered a single exercise — silently, with the numbers simply
 * gone the next time the client opened their program.
 *
 * <p><b>The request is therefore the whole truth about the routine.</b> A client that reads targets
 * must send them back. Omitting them means "no target", not "leave what was there".
 *
 * <p>Validation is deliberately loose about what a target IS — a prescription is not a limit, and
 * nothing validates a logged set against it. What is enforced is only that the number is
 * interpretable: a weight needs a unit ({@code CK_routine_exercises_target_unit} backs this up at
 * the database), and zero or negative reps are a typo rather than a prescription.
 */
public record RoutineExerciseRequest(
        @NotNull Long exerciseId,
        @DecimalMin(value = "0", message = "must be 0 or greater")
        @DecimalMax(value = WeightLimits.MAX, message = WeightLimits.MESSAGE) BigDecimal targetWeight,
        @Min(value = 1, message = "must be 1 or greater") Integer targetReps,
        @Pattern(regexp = "lb|kg", message = "must be lb or kg") String targetUnit,
        // The step's stable id when this row is an existing step (RoutineExerciseDto.id); null for a
        // step added in this edit. Optional and never validated: an id that is not one of this
        // routine's steps is simply a new step (RoutineService.update), and a build that predates
        // step ids sends none at all.
        Long id,
        // The step's shared settings (phase 3, V143): what a TIMED routine's step does. Read only when
        // the request carries a routineType (RoutineRequest#sendsStepSettings): a request without one
        // comes from a build that predates them, and the server keeps what each kept step has. The
        // bounds are the app's min:sec wheel and the column (NVARCHAR(200)).
        @Pattern(regexp = "countdown|until_done", message = "must be countdown or until_done") String stepMode,
        @Min(value = 1, message = "must be 1 second or more")
        @Max(value = 3599, message = "must be 59:59 or less") Integer durationSeconds,
        @Min(value = 0, message = "must be 0 or more")
        @Max(value = 3599, message = "must be 59:59 or less") Integer restAfterSeconds,
        @Size(max = 200, message = "must be 200 characters or fewer") String note,
        // The step's section (V147): warmup, main or cooldown. Null is a build from before sections,
        // and the server keeps what each kept step has (a new step is main).
        @Pattern(regexp = "warmup|main|cooldown", message = "must be warmup, main or cooldown") String section,
        // This person's different target for each set (V176; a round, on a timed routine), from the first.
        // Null is a build from before it: the server keeps the sets they planned (TargetSet).
        @Size(max = TargetSet.MAX, message = TargetSet.MAX_MESSAGE) List<@NotNull @Valid TargetSet> targetSets,
        // How many sets this person plans (V180), 0 for no number. Null is a build from before it: the
        // server keeps theirs.
        @Min(value = 0, message = "must be 0 or more")
        @Max(value = TargetSet.MAX, message = TargetSet.MAX_MESSAGE) Integer targetSetCount,
        // The exercises that can stand in for this one, in order (V182). Null is a build from before them,
        // and the server keeps the step's.
        @Size(max = StepAlternativeRequest.MAX, message = StepAlternativeRequest.MAX_MESSAGE)
        List<@NotNull @Valid StepAlternativeRequest> alternatives,
        // The exercise this person does here from now on, the step's own for none (V183). Null leaves
        // theirs: a build that doesn't know it, or a page where they didn't touch it.
        Long chosenExerciseId,
        // Their targets for exercises other than the step's own (V184). Null leaves them.
        @Size(max = 50, message = "cannot hold more than 50 targets")
        List<@NotNull @Valid ExerciseTarget> alternativeTargets,
        // Which of the request's circuits it is in (V206), from 0. Read only when the request has any, and
        // only on a Workout step (RoutineRequest#inPlayOrder).
        @Min(value = 0, message = "must be 0 or more") Integer circuit,
        // The top of a rep range (V221): null is a build from before them, 0 no range (TargetValues).
        @Min(value = 0, message = "must be 0 or more") Integer targetRepsMax,
        // On a step added in another's place (the builder's Replace), the id of the one it took. Each week of a
        // program has numbers for a step, and they go on to this one (RoutineTargets#carryToReplacements). Null
        // for anything else, and from a build before it.
        Long replacesStepId) {

    /** This row in another place in the routine. */
    RoutineExerciseRequest at(String newSection, Integer newCircuit) {
        return new RoutineExerciseRequest(exerciseId, targetWeight, targetReps, targetUnit, id, stepMode,
                durationSeconds, restAfterSeconds, note, newSection, targetSets, targetSetCount, alternatives,
                chosenExerciseId, alternativeTargets, newCircuit, targetRepsMax, replacesStepId);
    }

    /** This row for the steps of a copy, which are called something else there. */
    RoutineExerciseRequest forSteps(Map<Long, Long> steps) {
        return new RoutineExerciseRequest(exerciseId, targetWeight, targetReps, targetUnit, steps.getOrDefault(id, id), stepMode,
                durationSeconds, restAfterSeconds, note, section, targetSets, targetSetCount, alternatives,
                chosenExerciseId, alternativeTargets, circuit, targetRepsMax, steps.getOrDefault(replacesStepId, replacesStepId));
    }

    /** This row saying nothing about each round's target, which leaves the ones there are. */
    RoutineExerciseRequest withoutTargetSets() {
        return new RoutineExerciseRequest(exerciseId, targetWeight, targetReps, targetUnit, id, stepMode,
                durationSeconds, restAfterSeconds, note, section, null, targetSetCount, alternatives,
                chosenExerciseId, alternativeTargets, circuit, targetRepsMax, replacesStepId);
    }

    /** The settings this row carries, normalized (a blank note is none, a rest of 0 is none). */
    public StepSettings settings() {
        return new StepSettings(stepMode, durationSeconds, restAfterSeconds, note);
    }

    /** True when this carries a weight the client can actually render. */
    public boolean hasWeightTarget() {
        return targetWeight != null && targetUnit != null;
    }
}
