package com.worktrac.backend.routine;

import com.worktrac.backend.person.Person;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Everyone's own targets on routines ("Your targets", phase 2a, V139): the one place that reads or
 * writes {@code routine_step_targets} and its later sets ({@code routine_step_target_sets}, V176). What
 * everyone shares lives on the step; what is personal lives here, one row per person per step, and
 * every read and write names its person. Phase 3's time and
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
        List<StepValues> values = new ArrayList<>();
        for (RoutineExercise step : routine.getExercises()) {
            RoutineTargetsRequest.StepTarget t = byStep.get(step.getId());
            values.add(t == null ? StepValues.UNNAMED
                    : StepValues.of(TargetValues.of(t.targetWeight(), t.targetReps(), t.targetUnit()), t.targetSets()));
        }
        writeTargets(person.getId(), routine, values);
    }

    /**
     * One step's target as a save names it: the first set's values, and every set's when they differ.
     * {@code sets} null is a build from before V176, which knows only the first ({@link #writeTargets}).
     */
    private record StepValues(TargetValues first, List<TargetValues> sets) {
        static final StepValues UNNAMED = new StepValues(TargetValues.NONE, null);

        static StepValues of(TargetValues single, List<TargetSet> sets) {
            if (sets == null) {
                return new StepValues(single, null);
            }
            List<TargetValues> every = sets.stream().map(TargetSet::values).toList();
            return every.isEmpty() ? new StepValues(single, every) : new StepValues(every.getFirst(), every);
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
        List<StepValues> values = new ArrayList<>();
        for (int i = 0; i < routine.getExercises().size(); i++) {
            RoutineExerciseRequest row = i < rows.size() ? rows.get(i) : null;
            values.add(row == null ? StepValues.UNNAMED
                    : StepValues.of(TargetValues.of(row.targetWeight(), row.targetReps(), row.targetUnit()), row.targetSets()));
        }
        writeTargets(person.getId(), routine, values);
    }

    /**
     * One person's targets on one routine become exactly {@code values} (one per step, in step order):
     * a row is added or changed where there is a target and removed where there is none. Nobody
     * else's targets are touched.
     *
     * <p>⚠️ A save that names no sets (a build from before V176) leaves the ones there are, or renaming
     * a routine on an older phone would wipe somebody's planned rounds. Unless it changed that step's
     * one number: what they typed is then the target for every round, which is what that phone shows.
     */
    private void writeTargets(Long personId, Routine routine, List<StepValues> values) {
        Map<Long, RoutineStepTarget> existing = new HashMap<>();
        for (RoutineStepTarget target : targetRepository.findForRoutine(personId, routine.getId())) {
            existing.put(target.getStepId(), target);
        }
        List<RoutineExercise> steps = routine.getExercises();
        for (int i = 0; i < steps.size(); i++) {
            Long stepId = steps.get(i).getId();
            StepValues value = i < values.size() ? values.get(i) : StepValues.UNNAMED;
            RoutineStepTarget row = existing.get(stepId);
            List<TargetValues> later;
            if (value.sets() != null) {
                later = value.sets().stream().skip(1).toList();
            } else if (row != null && row.firstSet().sameAs(value.first())) {
                continue;
            } else {
                later = List.of();
            }
            if (value.first().isEmpty() && later.isEmpty()) {
                if (row != null) {
                    targetRepository.delete(row);
                }
            } else {
                if (row == null) {
                    row = new RoutineStepTarget(stepId, personId);
                }
                row.set(value.first().weight(), value.first().reps(), value.first().unit());
                row.setLaterSets(later);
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
        List<StepValues> values = new ArrayList<>();
        for (int i = 0; i < copy.getExercises().size(); i++) {
            Long sourceStepId = i < source.getExercises().size() ? source.getExercises().get(i).getId() : null;
            RoutineStepTarget own = sourceStepId == null ? null : theirs.get(sourceStepId);
            if (own != null && !own.isEmpty()) {
                values.add(new StepValues(own.firstSet(), own.everySet()));
            } else if (i < sourceSteps.size()) {
                RoutineExerciseDto step = sourceSteps.get(i);
                values.add(StepValues.of(TargetValues.of(step.targetWeight(), step.targetReps(), step.targetUnit()),
                        step.targetSets()));
            } else {
                values.add(StepValues.UNNAMED);
            }
        }
        writeTargets(target.getId(), copy, values);
    }
}
