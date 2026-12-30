package com.worktrac.backend.routine;

import com.worktrac.backend.exercise.Exercise;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Remembers what a routine held when somebody started it: the one writer of {@code routine_run_plans}.
 * Called by {@link RoutineRunService} inside the write that opens the run, so it covers every way of starting
 * one and every build, and runs once per run.
 *
 * <p>The routine is read when the run reaches the server. A workout done offline gets the routine as it is
 * when it syncs, the same as its targets ({@link RoutineTargets#keepForRun}).
 */
@Component
public class RoutineRunPlans {

    private final RoutineRunPlanRepository repository;
    private final RoutineChoices choices;
    private final Clock clock;

    public RoutineRunPlans(RoutineRunPlanRepository repository, RoutineChoices choices, Clock clock) {
        this.repository = repository;
        this.choices = choices;
        this.clock = clock;
    }

    /**
     * The id of this person's plan for the routine as it is now: their latest one while nothing in it has
     * changed, else a new one. Compared step by step, never by {@code routines.version}, which also moves for
     * a rename or a note and doesn't move for a person's own choice of exercise.
     *
     * <p>Nothing makes a plan unique, on purpose. Two starts at the same moment could each add the same one,
     * which costs a few rows; a unique index would refuse one of them, and the set that opened the run with it.
     */
    Long keep(Long personId, Routine routine) {
        List<RoutineRunPlan.Step> steps = stepsOf(personId, routine);
        return repository.findFirstByPersonIdAndRoutineIdOrderByIdDesc(personId, routine.getId())
                .filter(latest -> List.copyOf(latest.getSteps()).equals(steps))
                .orElseGet(() -> repository.save(
                        new RoutineRunPlan(personId, routine.getId(), clock.instant(), steps)))
                .getId();
    }

    private List<RoutineRunPlan.Step> stepsOf(Long personId, Routine routine) {
        Map<Long, Exercise> chosen = choices.forRoutine(personId, routine.getId());
        // The order they play in, which the list's own order isn't when a routine has sections or circuits.
        RoutineCircuits.Placed placed = RoutineCircuits.of(routine);
        List<RoutineExercise> inOrder = routine.getExercises().stream()
                .sorted(Comparator
                        .comparingInt((RoutineExercise step) -> RoutineExercise.sectionRank(step.getSection()))
                        .thenComparingInt(step -> Objects.requireNonNullElse(placed.indexOf(step), 0))
                        .thenComparingInt(RoutineExercise::getSortOrder).thenComparing(RoutineExercise::getId))
                .toList();
        List<RoutineRunPlan.Step> steps = new ArrayList<>();
        for (RoutineExercise step : inOrder) {
            Exercise instead = chosen.get(step.getId());
            StepSettings settings = step.getSettings();
            // A time is kept, hidden, on an Until done step, and on a rep exercise when Timed goes off (V143):
            // not a plan then. A hold's is what a self-paced routine shows too.
            boolean countdown = (Routine.TIMED.equals(routine.getRoutineType()) || step.getExercise().isDurationTracked())
                    && StepSettings.COUNTDOWN.equals(settings.stepMode());
            steps.add(new RoutineRunPlan.Step(steps.size() + 1, step.getId(), step.getExercise().getId(),
                    instead == null ? null : instead.getId(),
                    RoutineCircuits.roundsAt(routine, placed, step),
                    countdown ? settings.durationSeconds() : null));
        }
        return steps;
    }
}
