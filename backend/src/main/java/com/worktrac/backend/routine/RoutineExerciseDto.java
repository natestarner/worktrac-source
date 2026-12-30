package com.worktrac.backend.routine;

import com.worktrac.backend.exercise.Exercise;

import java.math.BigDecimal;
import java.util.List;

/**
 * One exercise in a routine, with whatever the trainer prescribed for it.
 *
 * <p>{@code id} is the step's own, stable id (routine_exercises.id, phase 1d): it survives saves,
 * reorders and renames, so sets logged at a step, the routine's report and (later) each person's
 * targets stay with it. A client that edits the routine sends it back ({@code RoutineExerciseRequest}).
 *
 * <p>The targets are the requesting PERSON's (phase 2a, {@code routine_step_targets}), not the step's:
 * one routine, opened from two people's lists, shows each their own. {@code ownTarget} says whether
 * they are the person's own or (on a family routine) the creator's reps standing in.
 *
 * <p>⚠️ A weight and its unit are null together or set together — see
 * {@code RoutineExercise.setTarget} and {@code CK_routine_exercises_target_unit}. A consumer must
 * treat a null {@code targetWeight} as "no target at all" rather than as "zero", and must never
 * render a weight without its unit.
 *
 * <p>{@code stepMode}, {@code durationSeconds}, {@code restAfterSeconds} and {@code note} (phase 3, V143)
 * are the step's SHARED settings, the same for everyone: Countdown or Until done, its time, the rest
 * after it, and the step note. The note shows in both kinds of routine. The rest mean something only on a
 * timed one ({@code RoutineDto.routineType}); on a standard one they are kept, hidden, for when Timed is turned back on. All null on a step that has
 * never been in a timed routine, and the app then fills in a default.
 *
 * <p>{@code targetSets} (V176) is the person's different target for each set, from the first (so its
 * first entry repeats the three target fields), or null when the one target is for every set. A build
 * from before it reads the three fields and plays the first set's target every round.
 *
 * <p>{@code targetRepsMax} (V221) is the top of a rep range whose bottom is {@code targetReps}, or null for one
 * number. A build from before it aims for the bottom.
 *
 * <p>{@code targetSetCount} (V180) is how many sets the person plans on a self-paced routine, or null for no
 * number. Only ever their own: on a family routine nobody is shown another person's.
 *
 * <p>{@code plan} (V226) is the sets and reps the routine itself asks for, the same for everyone. The app shows them
 * as the target of a person with none of their own (utils/planTargets.js); the three target fields only ever carry
 * the first set's reps of it, and on a Family routine alone, for a build from before it.
 *
 * <p>{@code alternatives} (V182) are the exercises that can stand in for this one, each with its own note.
 * {@code chosen} (V183) is the one the requesting person does instead, or null when they do the step's own;
 * it may be none of the alternatives (one taken off the routine stays with whoever does it).
 * {@code alternativeTargets} (V184) are their targets for exercises other than the step's own. The
 * exercise and target fields above stay about the step's OWN exercise, so a build from before these
 * plays the routine as it was written; {@code frontend/src/utils/stepAlternatives.js} puts them together.
 * Each exercise's {@code trackingType} says whether one's reps can carry over to another.
 *
 * <p><b>A prescription, not a limit.</b> Nothing validates a logged set against these numbers, and
 * nothing should: a client who lifts more than prescribed has had a good day, not made a mistake.
 */
public record RoutineExerciseDto(Long exerciseId, String exerciseName,
                                 BigDecimal targetWeight, Integer targetReps, String targetUnit, Long id,
                                 boolean ownTarget,
                                 String stepMode, Integer durationSeconds, Integer restAfterSeconds, String note,
                                 String section, List<TargetSet> targetSets, Integer targetSetCount,
                                 List<Alternative> alternatives, Chosen chosen,
                                 List<ExerciseTarget> alternativeTargets, String trackingType, Long circuitId,
                                 Integer targetRepsMax, PlanTarget plan) {

    public record Alternative(Long exerciseId, String exerciseName, String note, String trackingType) {
    }

    public record Chosen(Long exerciseId, String exerciseName, String trackingType) {
    }

    /**
     * The step with the targets of the person whose list it is in (phase 2a): their own when they have
     * set some ({@code ownTarget} true); on a family routine they haven't, the REPS its maker planned
     * and never a weight (the plan's "Targets someone hasn't set"); otherwise none. A build from
     * before phase 2 reads these three fields as it always did, so its Log screen shows each person
     * their own target.
     *
     * @param own    the person's own targets for this step's own exercise, or null
     * @param others their targets here for other exercises
     * @param chosen the exercise they do instead, or null
     * @param family whether the routine is a Family one, where the step's shared reps count
     * @param circuit the circuit it is in (V206), or null
     */
    public static RoutineExerciseDto from(RoutineExercise step, RoutineStepTarget own, List<RoutineStepTarget> others,
                                          Exercise chosen, boolean family, RoutineCircuit circuit) {
        BigDecimal weight = null;
        Integer reps = null;
        Integer repsMax = null;
        String unit = null;
        List<TargetSet> sets = null;
        if (own != null && !own.isEmpty()) {
            weight = own.getTargetWeight();
            reps = own.getTargetReps();
            repsMax = own.firstSet().repsMax();
            unit = own.getTargetUnit();
            List<TargetValues> every = own.everySet();
            sets = every.isEmpty() ? null : every.stream().map(TargetSet::from).toList();
        } else if (family) {
            reps = step.getSharedReps();
            repsMax = step.getSharedRepsMax();
        }
        return new RoutineExerciseDto(
                step.getExercise().getId(),
                step.getExercise().getName(),
                weight,
                reps,
                unit,
                step.getId(),
                own != null && !own.isEmpty(),
                step.getSettings().stepMode(),
                step.getSettings().durationSeconds(),
                step.getSettings().restAfterSeconds(),
                step.getSettings().note(),
                step.getSection(),
                sets,
                own == null ? null : own.getSetCount(),
                step.getAlternatives().stream()
                        .map(a -> new Alternative(a.getExercise().getId(), a.getExercise().getName(), a.getNote(),
                                a.getExercise().getTrackingType()))
                        .toList(),
                chosen == null ? null : new Chosen(chosen.getId(), chosen.getName(), chosen.getTrackingType()),
                others.stream().filter(target -> !target.isEmpty()).map(ExerciseTarget::from).toList(),
                step.getExercise().getTrackingType(),
                circuit == null ? null : circuit.getId(),
                repsMax,
                step.getPlan());
    }
}
