package com.worktrac.backend.routine;

import com.worktrac.backend.person.Person;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Everyone's own targets on routines ("Your targets", phase 2a, V139): the one place that reads or
 * writes {@code routine_step_targets}. What everyone shares lives on the step; what is personal lives
 * here, one row per person per step, and every read and write names its person. Phase 3's time and
 * cardio targets join this class and that table rather than finding a new home.
 *
 * <p>Called from {@link RoutineService} inside its transactions, after the person guard has run;
 * nothing here decides who may do what.
 */
@Component
public class RoutineTargets {

    private final RoutineStepTargetRepository targetRepository;

    public RoutineTargets(RoutineStepTargetRepository targetRepository) {
        this.targetRepository = targetRepository;
    }

    /** Every target the person has, by step: one statement keyed on the person, whatever the list. */
    public Map<Long, RoutineStepTarget> ownByStep(Long personId) {
        Map<Long, RoutineStepTarget> own = new HashMap<>();
        for (RoutineStepTarget target : targetRepository.findByPersonId(personId)) {
            own.put(target.getStepId(), target);
        }
        return own;
    }

    /**
     * The reps a family routine shows anyone with no target of their own
     * ({@link RoutineExercise#getSharedReps}) become the ones just written for {@code person}. Never the
     * weight. Called when they are the maker's own ({@code all}: the routine was just made or shared, or
     * it is the maker who saved), and otherwise only for steps nobody has planned yet ({@code added}).
     */
    public void shareReps(Person person, Routine routine, boolean all, Set<Long> added) {
        Map<Long, RoutineStepTarget> theirs = new HashMap<>();
        for (RoutineStepTarget target : targetRepository.findForRoutine(person.getId(), routine.getId())) {
            theirs.put(target.getStepId(), target);
        }
        for (RoutineExercise step : routine.getExercises()) {
            if (all || added.contains(step.getId())) {
                RoutineStepTarget target = theirs.get(step.getId());
                step.setSharedReps(target == null ? null : target.getTargetReps());
            }
        }
    }

    /**
     * "Your targets" saved on their own, by step id: the person's targets on this routine become
     * exactly what the request names. A step it leaves out has none afterwards; a step id that isn't
     * this routine's is skipped, not refused (a stale page).
     */
    public void writeFromRequest(Person person, Routine routine, RoutineTargetsRequest request) {
        Map<Long, RoutineTargetsRequest.StepTarget> byStep = new HashMap<>();
        for (RoutineTargetsRequest.StepTarget target : request.targets()) {
            byStep.putIfAbsent(target.stepId(), target);
        }
        List<TargetValues> values = new ArrayList<>();
        for (RoutineExercise step : routine.getExercises()) {
            RoutineTargetsRequest.StepTarget t = byStep.get(step.getId());
            values.add(t == null ? TargetValues.NONE
                    : TargetValues.of(t.targetWeight(), t.targetReps(), t.targetUnit()));
        }
        writeTargets(person.getId(), routine, values);
    }

    /** A target as written: a weight with its unit, reps, or nothing. */
    record TargetValues(BigDecimal weight, Integer reps, String unit) {
        static final TargetValues NONE = new TargetValues(null, null, null);

        static TargetValues of(BigDecimal weight, Integer reps, String unit) {
            // A weight with no unit can't be read, so it is no weight (RoutineExerciseRequest.hasWeightTarget).
            BigDecimal w = weight != null && unit != null ? weight : null;
            return new TargetValues(w, reps, w == null ? null : unit);
        }

        boolean isEmpty() {
            return weight == null && reps == null;
        }
    }

    /**
     * Writes this person's own targets from a create or save, by POSITION: the request's rows and the
     * routine's steps are in the same order once {@code RoutineService#keepSteps} has run.
     *
     * <p>⚠️ By position, not by exercise id: the same exercise may appear twice in one routine (a top
     * set and a back-off set), and matching by id would give both the first one's target.
     */
    public void writeFromRows(Person person, Routine routine, List<RoutineExerciseRequest> rows) {
        List<TargetValues> values = new ArrayList<>();
        for (int i = 0; i < routine.getExercises().size(); i++) {
            RoutineExerciseRequest row = i < rows.size() ? rows.get(i) : null;
            values.add(row == null ? TargetValues.NONE
                    : TargetValues.of(row.targetWeight(), row.targetReps(), row.targetUnit()));
        }
        writeTargets(person.getId(), routine, values);
    }

    /**
     * One person's targets on one routine become exactly {@code values} (one per step, in step order):
     * a row is added or changed where there is a target and removed where there is none. Nobody
     * else's targets are touched.
     */
    private void writeTargets(Long personId, Routine routine, List<TargetValues> values) {
        Map<Long, RoutineStepTarget> existing = new HashMap<>();
        for (RoutineStepTarget target : targetRepository.findForRoutine(personId, routine.getId())) {
            existing.put(target.getStepId(), target);
        }
        List<RoutineExercise> steps = routine.getExercises();
        for (int i = 0; i < steps.size(); i++) {
            Long stepId = steps.get(i).getId();
            TargetValues value = i < values.size() ? values.get(i) : TargetValues.NONE;
            RoutineStepTarget row = existing.get(stepId);
            if (value.isEmpty()) {
                if (row != null) {
                    targetRepository.delete(row);
                }
            } else {
                if (row == null) {
                    row = new RoutineStepTarget(stepId, personId);
                }
                row.set(value.weight(), value.reps(), value.unit());
                targetRepository.save(row);
            }
        }
    }

    /**
     * A copy carries targets: copying is how a trainer assigns a program, and a template whose numbers
     * didn't travel would arrive as a bare list of names. For each step the new person's OWN target on
     * the original wins (somebody copying a family routine keeps their numbers, never a parent's);
     * otherwise the targets as the original's person saw them. By position, as everywhere.
     */
    public void copyOnto(Routine source, List<RoutineExerciseDto> sourceSteps, Person target, Routine copy) {
        Map<Long, RoutineStepTarget> theirs = new HashMap<>();
        if (source.isFamily()) {
            for (RoutineStepTarget t : targetRepository.findForRoutine(target.getId(), source.getId())) {
                theirs.put(t.getStepId(), t);
            }
        }
        List<TargetValues> values = new ArrayList<>();
        for (int i = 0; i < copy.getExercises().size(); i++) {
            Long sourceStepId = i < source.getExercises().size() ? source.getExercises().get(i).getId() : null;
            RoutineStepTarget own = sourceStepId == null ? null : theirs.get(sourceStepId);
            if (own != null && !own.isEmpty()) {
                values.add(TargetValues.of(own.getTargetWeight(), own.getTargetReps(), own.getTargetUnit()));
            } else if (i < sourceSteps.size()) {
                RoutineExerciseDto step = sourceSteps.get(i);
                values.add(TargetValues.of(step.targetWeight(), step.targetReps(), step.targetUnit()));
            } else {
                values.add(TargetValues.NONE);
            }
        }
        writeTargets(target.getId(), copy, values);
    }
}
