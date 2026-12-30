package com.worktrac.backend.routine;

import com.worktrac.backend.exercise.Exercise;
import com.worktrac.backend.person.Person;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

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
    private final RoutineRunTargetWriter runTargets;
    private final RoutineExerciseRepository stepRepository;
    private final RoutineChoices choices;
    private final ProgramTargets programTargets;

    public RoutineTargets(RoutineStepTargetRepository targetRepository,
                          RoutineRunTargetWriter runTargets,
                          RoutineExerciseRepository stepRepository, RoutineChoices choices,
                          ProgramTargets programTargets) {
        this.programTargets = programTargets;
        this.stepRepository = stepRepository;
        this.choices = choices;
        this.targetRepository = targetRepository;
        this.runTargets = runTargets;
    }

    /**
     * A step put in another's place takes over what each week of a program has for the old one: this person's own
     * sets and reps and the plan's, never a weight, as with an alternative. Without it an easy week quietly went
     * back to the routine's usual sets. Anybody else's own for the old exercise stay behind, as they do here.
     *
     * @param kindsBefore each step the routine had, and how its exercise is tracked: reps mean nothing to a hold
     */
    void carryToReplacements(Person person, Routine routine, List<RoutineExerciseRequest> rows, Map<Long, String> kindsBefore) {
        Set<Long> still = routine.getExercises().stream().map(RoutineExercise::getId).collect(Collectors.toSet());
        for (int i = 0; i < rows.size() && i < routine.getExercises().size(); i++) {
            Long from = rows.get(i).replacesStepId();
            RoutineExercise step = routine.getExercises().get(i);
            if (from == null || still.contains(from) || !kindsBefore.containsKey(from) || kindsBefore.containsKey(step.getId())) {
                continue;
            }
            programTargets.carry(person.getId(), routine.getId(), from, step.getId(),
                    kindsBefore.get(from).equals(step.getExercise().getTrackingType()));
        }
    }

    /**
     * Keeps what this person is aiming for in a run that has just opened (V181): their own targets, never
     * a family routine's shared reps, unless the program workout it was started from has numbers of its own
     * ({@link ProgramTargets}), which are what they were shown. Called once per run, by {@link RoutineRunService}, inside the
     * write that opened it.
     *
     * <p>The targets are read when the run reaches the server. A workout done offline keeps the ones the
     * server has when it syncs, so a target changed in between is the one kept.
     */
    public void keepForRun(RoutineRun run, Long programWorkoutId) {
        if (run.getRoutineId() == null) {
            return;
        }
        List<RoutineRunTargetWriter.Row> rows = new ArrayList<>();
        Own own = Own.of(targetRepository.findForRoutine(run.getPersonId(), run.getRoutineId()));
        Map<Long, Exercise> chosen = choices.forRoutine(run.getPersonId(), run.getRoutineId());
        Set<Long> planned = new HashSet<>();
        for (ProgramStepTarget target : programTargets.forRun(run.getPersonId(), programWorkoutId, run.getRoutineId())) {
            Long stepId = target.stepId();
            planned.add(stepId);
            if (chosen.containsKey(stepId) && !carries(stepId, chosen.get(stepId))) {
                continue;
            }
            List<TargetValues> every = target.everySet();
            for (int i = 0; i < every.size(); i++) {
                TargetValues values = chosen.containsKey(stepId) ? every.get(i).withoutWeight() : every.get(i);
                rows.add(new RoutineRunTargetWriter.Row(stepId, i + 1, target.setCount(), values));
            }
        }
        for (Long stepId : own.steps()) {
            if (planned.contains(stepId)) {
                continue;
            }
            RoutineStepTarget target = own.forExercise(stepId, chosen.containsKey(stepId) ? chosen.get(stepId).getId() : null);
            // Doing another exercise with no target of its own: the sets and reps of the step's, never its weight.
            boolean carried = target == null || target.isEmpty();
            if (carried) {
                target = chosen.containsKey(stepId) && carries(stepId, chosen.get(stepId)) ? own.byStep().get(stepId) : null;
            }
            if (target == null || target.isEmpty()) {
                continue;
            }
            List<TargetValues> every = target.everySet();
            if (every.isEmpty()) {
                every = List.of(target.firstSet());
            }
            for (int i = 0; i < every.size(); i++) {
                TargetValues values = carried ? every.get(i).withoutWeight() : every.get(i);
                rows.add(new RoutineRunTargetWriter.Row(stepId, i + 1, target.getSetCount(), values));
            }
        }
        runTargets.write(run.getId(), rows);
    }

    // Reps mean nothing to a hold, or seconds to reps (utils/stepAlternatives.js#carriedTarget).
    private boolean carries(Long stepId, Exercise instead) {
        return stepRepository.findById(stepId)
                .map(step -> step.getExercise().isDurationTracked() == instead.isDurationTracked()).orElse(false);
    }

    /**
     * One person's targets: by step for each step's own exercise, and by step for every other exercise
     * they have one for there (V184).
     */
    record Own(Map<Long, RoutineStepTarget> byStep, Map<Long, List<RoutineStepTarget>> others) {

        static final Own NONE = new Own(Map.of(), Map.of());

        static Own of(List<RoutineStepTarget> targets) {
            Map<Long, RoutineStepTarget> byStep = new HashMap<>();
            Map<Long, List<RoutineStepTarget>> others = new HashMap<>();
            for (RoutineStepTarget target : targets) {
                if (target.getExerciseId() == null) {
                    byStep.put(target.getStepId(), target);
                } else {
                    others.computeIfAbsent(target.getStepId(), id -> new ArrayList<>()).add(target);
                }
            }
            return new Own(byStep, others);
        }

        Set<Long> steps() {
            Set<Long> steps = new LinkedHashSet<>(byStep.keySet());
            steps.addAll(others.keySet());
            return steps;
        }

        List<RoutineStepTarget> othersAt(Long stepId) {
            return others.getOrDefault(stepId, List.of());
        }

        /** Their target at a step for one exercise, null being the step's own. */
        RoutineStepTarget forExercise(Long stepId, Long exerciseId) {
            return exerciseId == null ? byStep.get(stepId)
                    : othersAt(stepId).stream().filter(t -> t.getExerciseId().equals(exerciseId)).findFirst().orElse(null);
        }
    }

    /** Every target the person has: one statement keyed on the person, whatever the list. */
    Own ownOf(Long personId) {
        return Own.of(targetRepository.findByPersonId(personId));
    }

    /** The sets and reps this person aims for at each step, by step: what {@link #writePlan} compares. */
    public Map<Long, PlanTarget> setsAndReps(Person person, Routine routine) {
        Map<Long, PlanTarget> theirs = new HashMap<>();
        Own.of(targetRepository.findForRoutine(person.getId(), routine.getId())).byStep().forEach((stepId, target) -> {
            if (target.plan() != null) {
                theirs.put(stepId, target.plan());
            }
        });
        return theirs;
    }

    /**
     * The routine's own sets and reps ({@link RoutineExercise#getPlan}) become the ones just written for
     * {@code person}, at the steps that are theirs to plan. Never the weight.
     *
     * <p>⚠️ Only ever called by a save of the routine itself, or by sharing it. "Your targets" and a suggestion
     * taken on Log move one person's own and nothing here: until V226 "Try one more rep" quietly moved what the whole
     * family was shown.
     *
     * @param before {@link #setsAndReps} from before the save ({@link PlanTarget#after})
     */
    public void writePlan(Person person, Routine routine, Map<Long, PlanTarget> before, Predicate<RoutineExercise> plans) {
        Map<Long, PlanTarget> now = setsAndReps(person, routine);
        for (RoutineExercise step : routine.getExercises()) {
            if (plans.test(step)) {
                step.setPlan(PlanTarget.after(step.getPlan(), before.get(step.getId()), now.get(step.getId())));
            }
        }
    }

    /**
     * "Your targets" saved on their own, by step id: the person's targets on this routine become
     * exactly what the request names. A step it leaves out has none afterwards; a step id that isn't
     * this routine's is skipped, not refused (a stale page).
     *
     * <p>⚠️ One that names no targets for other exercises is from an app from before those (V184), which came
     * out with circuits (V206): it may have been shown one round of several ({@link RoutineCircuits}).
     */
    public void writeFromRequest(Person person, Routine routine, RoutineTargetsRequest request) {
        Map<Long, RoutineTargetsRequest.StepTarget> byStep = new HashMap<>();
        for (RoutineTargetsRequest.StepTarget target : request.targets()) {
            byStep.putIfAbsent(target.stepId(), target);
        }
        RoutineCircuits.Placed circuits = RoutineCircuits.of(routine);
        List<StepValues> values = new ArrayList<>();
        for (RoutineExercise step : routine.getExercises()) {
            RoutineTargetsRequest.StepTarget t = byStep.get(step.getId());
            boolean oneRoundShown = t != null && t.alternativeTargets() == null
                    && RoutineCircuits.showOldAppsOneRound(routine.isTimed(), circuits, step);
            values.add(t == null ? StepValues.UNNAMED
                    : StepValues.of(TargetValues.of(t.targetWeight(), t.targetReps(), t.targetRepsMax(), t.targetUnit()),
                            oneRoundShown ? null : t.targetSets(), t.targetSetCount()));
        }
        writeTargets(person.getId(), routine, values,
                routine.getExercises().stream().map(step -> byStep.get(step.getId()))
                        .map(t -> t == null ? null : t.alternativeTargets()).toList());
    }

    /**
     * One step's target as a save names it: the first set's values, and every set's when they differ.
     * {@code sets} null is a build from before V176, which knows only the first ({@link #writeTargets});
     * {@code count} null is one from before V180, and 0 is no number of sets.
     */
    private record StepValues(TargetValues first, List<TargetValues> sets, Integer count) {
        static final StepValues UNNAMED = new StepValues(TargetValues.NONE, null, null);

        static StepValues of(TargetValues single, List<TargetSet> sets, Integer count) {
            if (sets == null) {
                return new StepValues(single, null, count);
            }
            List<TargetValues> every = sets.stream().map(TargetSet::values).toList();
            return new StepValues(every.isEmpty() ? single : every.getFirst(), every, count);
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
                    : StepValues.of(TargetValues.of(row.targetWeight(), row.targetReps(), row.targetRepsMax(), row.targetUnit()), row.targetSets(),
                            row.targetSetCount()));
        }
        List<List<ExerciseTarget>> others = new ArrayList<>();
        for (int i = 0; i < routine.getExercises().size(); i++) {
            others.add(i < rows.size() ? rows.get(i).alternativeTargets() : null);
        }
        writeTargets(person.getId(), routine, values, others);
    }

    /**
     * One person's targets on one routine become exactly {@code values} (one per step, in step order):
     * a row is added or changed where there is a target and removed where there is none. Nobody
     * else's targets are touched.
     *
     * <p>⚠️ A save that names no sets (a build from before V176) leaves the ones there are, or renaming
     * a routine on an older phone would wipe somebody's planned rounds. Unless it changed that step's
     * one number: what they typed is then the target for every round, which is what that phone shows. The
     * number of sets (V180) is left alone the same way, and goes with a target that phone took away.
     *
     * <p>{@code others} is each step's targets for exercises other than its own (V184), or null to leave
     * the ones there are. One is taken only for an exercise the person could be doing there: an
     * alternative, the one they chose, or one they already had a target for.
     */
    private void writeTargets(Long personId, Routine routine, List<StepValues> values,
                              List<List<ExerciseTarget>> others) {
        Own own = Own.of(targetRepository.findForRoutine(personId, routine.getId()));
        Map<Long, RoutineStepTarget> existing = own.byStep();
        List<RoutineExercise> steps = routine.getExercises();
        for (int i = 0; i < steps.size(); i++) {
            Long stepId = steps.get(i).getId();
            StepValues value = i < values.size() ? values.get(i) : StepValues.UNNAMED;
            writeOne(existing.get(stepId), stepId, personId, null, value);
        }
        Map<Long, Exercise> chosen = null;
        for (int i = 0; i < steps.size(); i++) {
            List<ExerciseTarget> sent = i < others.size() ? others.get(i) : null;
            RoutineExercise step = steps.get(i);
            if (sent == null || (sent.isEmpty() && own.othersAt(step.getId()).isEmpty())) {
                continue;
            }
            chosen = chosen == null ? choices.forRoutine(personId, routine.getId()) : chosen;
            Set<Long> possible = new HashSet<>();
            step.getAlternatives().forEach(a -> possible.add(a.getExercise().getId()));
            own.othersAt(step.getId()).forEach(target -> possible.add(target.getExerciseId()));
            if (chosen.containsKey(step.getId())) {
                possible.add(chosen.get(step.getId()).getId());
            }
            Map<Long, ExerciseTarget> byExercise = new LinkedHashMap<>();
            sent.stream().filter(target -> possible.contains(target.exerciseId()))
                    .forEach(target -> byExercise.putIfAbsent(target.exerciseId(), target));
            for (RoutineStepTarget row : own.othersAt(step.getId())) {
                if (!byExercise.containsKey(row.getExerciseId())) {
                    targetRepository.delete(row);
                }
            }
            byExercise.forEach((exerciseId, target) -> writeOne(own.forExercise(step.getId(), exerciseId), step.getId(),
                    personId, exerciseId, StepValues.of(target.values(), target.targetSets(), target.targetSetCount())));
        }
    }

    /**
     * One target moves from {@code from} to {@code to} ({@link RaiseTargetRequest}), keeping its number of
     * sets. Nothing happens unless it still reads {@code from}. A first target is made only for an exercise the
     * person could be doing there again: the step's own, an alternative, or the one they chose.
     */
    public void raise(Person person, Routine routine, RoutineExercise step, RaiseTargetRequest request) {
        Long exerciseId = step.getExercise().getId().equals(request.exerciseId()) ? null : request.exerciseId();
        RoutineStepTarget row = Own.of(targetRepository.findForRoutine(person.getId(), routine.getId()))
                .forExercise(step.getId(), exerciseId);
        TargetValues first = row == null ? TargetValues.NONE : row.firstSet();
        List<TargetValues> every = row == null ? List.of() : row.everySet();
        if (!first.sameAs(request.from().values()) || !sameSets(every, request.from().everySet())) {
            return;
        }
        if (row == null && exerciseId != null && !couldDo(person, routine, step, exerciseId)) {
            return;
        }
        List<TargetValues> to = request.to().everySet();
        writeOne(row, step.getId(), person.getId(), exerciseId,
                new StepValues(to.isEmpty() ? request.to().values() : to.getFirst(), to, null));
    }

    private static boolean sameSets(List<TargetValues> one, List<TargetValues> other) {
        return one.size() == other.size()
                && IntStream.range(0, one.size()).allMatch(i -> one.get(i).sameAs(other.get(i)));
    }

    private boolean couldDo(Person person, Routine routine, RoutineExercise step, Long exerciseId) {
        Exercise chosen = choices.forRoutine(person.getId(), routine.getId()).get(step.getId());
        return chosen != null && chosen.getId().equals(exerciseId)
                || step.getAlternatives().stream().anyMatch(a -> a.getExercise().getId().equals(exerciseId));
    }

    private void writeOne(RoutineStepTarget row, Long stepId, Long personId, Long exerciseId, StepValues value) {
        boolean sameFirst = row != null && row.firstSet().sameAs(value.first());
        List<TargetValues> held = row == null ? List.of() : row.everySet().isEmpty() ? List.of(row.firstSet()) : row.everySet();
        TargetValues first = value.first().over(held.isEmpty() ? null : held.getFirst());
        if (sameFirst && Objects.equals(first.repsMax(), held.getFirst().repsMax()) && value.sets() == null
                && value.count() == null) {
            return;
        }
        List<TargetValues> later;
        if (value.sets() != null) {
            later = new ArrayList<>();
            for (int i = 1; i < value.sets().size(); i++) {
                later.add(value.sets().get(i).over(i < held.size() ? held.get(i) : null));
            }
        } else {
            later = sameFirst ? held.stream().skip(1).toList() : List.of();
        }
        boolean none = first.isEmpty() && later.isEmpty();
        Integer count;
        if (value.count() != null) {
            count = value.count() == 0 ? null : value.count();
        } else {
            count = row == null || (none && !sameFirst) ? null : row.getSetCount();
        }
        if (none && count == null) {
            if (row != null) {
                targetRepository.delete(row);
            }
            return;
        }
        if (row == null) {
            row = new RoutineStepTarget(stepId, personId, exerciseId);
        }
        row.set(first);
        row.setLaterSets(later);
        row.setSetCount(count);
        targetRepository.save(row);
    }

    /**
     * A copy carries targets: copying is how a trainer assigns a program, and a template whose numbers
     * didn't travel would arrive as a bare list of names. For each step the new person's OWN target on
     * the original wins (somebody copying a family routine keeps their numbers, never a parent's);
     * otherwise the targets as the original's person saw them. By position, as everywhere. Their targets
     * for the step's alternatives come the same way, so call it once the copy has its alternatives and
     * its person's choices.
     */
    public void copyOnto(Routine source, List<RoutineExerciseDto> sourceSteps, Person target, Routine copy) {
        Own own = source.isFamily() ? Own.of(targetRepository.findForRoutine(target.getId(), source.getId())) : Own.NONE;
        Map<Long, RoutineStepTarget> theirs = own.byStep();
        List<StepValues> values = new ArrayList<>();
        List<List<ExerciseTarget>> others = new ArrayList<>();
        for (int i = 0; i < copy.getExercises().size(); i++) {
            Long sourceStepId = i < source.getExercises().size() ? source.getExercises().get(i).getId() : null;
            RoutineStepTarget mine = sourceStepId == null ? null : theirs.get(sourceStepId);
            // Theirs first: writeTargets takes the first target it is given for an exercise.
            List<ExerciseTarget> forOthers = new ArrayList<>();
            if (sourceStepId != null) {
                own.othersAt(sourceStepId).forEach(t -> forOthers.add(ExerciseTarget.from(t)));
            }
            if (i < sourceSteps.size()) {
                forOthers.addAll(sourceSteps.get(i).alternativeTargets());
            }
            others.add(forOthers);
            if (mine != null && !mine.isEmpty()) {
                values.add(new StepValues(mine.firstSet(), mine.everySet(), noNumberAsZero(mine.getSetCount())));
            } else if (i < sourceSteps.size()) {
                RoutineExerciseDto step = sourceSteps.get(i);
                // With none of their own, the original's person saw the plan's.
                PlanTarget plan = step.ownTarget() ? null : step.plan();
                values.add(plan == null
                        ? StepValues.of(TargetValues.of(step.targetWeight(), step.targetReps(), step.targetRepsMax(), step.targetUnit()),
                                step.targetSets(), noNumberAsZero(step.targetSetCount()))
                        : new StepValues(plan.sets().isEmpty() ? TargetValues.NONE : plan.values().getFirst(), plan.values(),
                                noNumberAsZero(plan.setCount())));
            } else {
                values.add(StepValues.UNNAMED);
            }
        }
        writeTargets(target.getId(), copy, values, others);
    }

    private static Integer noNumberAsZero(Integer count) {
        return count == null ? 0 : count;
    }

    /** Everybody's own targets on {@code source} become theirs on {@code copy}, which has the same steps in the same places. */
    void copyForEveryone(Routine source, Routine copy) {
        Map<Long, Long> steps = RoutineExercise.stepsByPlace(source, copy);
        for (RoutineStepTarget from : targetRepository.findForRoutine(source.getId())) {
            RoutineStepTarget row = new RoutineStepTarget(steps.get(from.getStepId()), from.getPersonId(), from.getExerciseId());
            row.set(from.firstSet());
            row.setLaterSets(from.everySet().stream().skip(1).toList());
            row.setSetCount(from.getSetCount());
            targetRepository.save(row);
        }
        targetRepository.flush();
    }
}
