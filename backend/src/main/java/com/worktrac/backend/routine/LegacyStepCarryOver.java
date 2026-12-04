package com.worktrac.backend.routine;

import java.util.ArrayList;
import java.util.List;

/**
 * Keeps a timed routine's step settings when an app build that predates them saves the routine.
 *
 * <p>⚠️ <b>Why this exists.</b> {@code RoutineService.update} rebuilds a routine from the request, and
 * the request is the whole truth about it. An App Store build from before timed routines sends
 * every exercise with its weight/reps target but knows nothing of step mode, time, rest or note, so
 * without this a person renaming a timed routine on an un-updated iPad would wipe every time in it.
 * App Store builds keep calling for months ({@code api-compatibility.md}), so this is not a
 * transition-period nicety.
 *
 * <p><b>How a request is recognised as one.</b> A current client always sends {@code routineType};
 * an older one never does. The client also omits it when the routine it edited was read before the
 * field existed (a cached list), so a stale cache cannot flatten a routine either.
 *
 * <p><b>How steps are matched.</b> The older build may have reordered, removed or added exercises,
 * so position means nothing. Each requested step takes the plan of the FIRST not-yet-used existing
 * step with the same exercise, walking both lists in order. Two occurrences of one exercise keep
 * their own plans in order ("bike 5:00 ... bike 2:00" stays that way unless the older build swapped
 * the two, which it cannot tell apart anyway). An exercise the older build added gets no plan, and
 * the editor flags it as not configured.
 *
 * <p>Pure on purpose, so {@code LegacyStepCarryOverTest} pins it without a database.
 */
public final class LegacyStepCarryOver {

    private LegacyStepCarryOver() {
    }

    /** An existing step, read before the routine's steps are cleared. */
    public record ExistingStep(Long exerciseId, StepPlan plan) {
    }

    /**
     * @return one plan per requested exercise id, in request order; {@link StepPlan#NONE} where no
     *         existing step of that exercise was left to take one from
     */
    public static List<StepPlan> plansFor(List<ExistingStep> existing, List<Long> requestedExerciseIds) {
        boolean[] used = new boolean[existing.size()];
        List<StepPlan> plans = new ArrayList<>(requestedExerciseIds.size());
        for (Long exerciseId : requestedExerciseIds) {
            StepPlan plan = StepPlan.NONE;
            for (int i = 0; i < existing.size(); i++) {
                if (!used[i] && existing.get(i).exerciseId().equals(exerciseId)) {
                    used[i] = true;
                    plan = existing.get(i).plan() == null ? StepPlan.NONE : existing.get(i).plan();
                    break;
                }
            }
            plans.add(plan);
        }
        return plans;
    }
}
