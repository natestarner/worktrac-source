package com.worktrac.backend.routine;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.Min;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * The sets and reps a plan asks for at one exercise (V226, V227), the same for everyone doing it. It has no weight
 * to give: that is each person's own, and so is the target they set themselves ({@link RoutineStepTarget}), which
 * the app puts over this one.
 *
 * @param setCount how many sets, or null for no number
 * @param sets     one entry for every set, or one per set where they differ; empty where no reps are planned
 */
public record PlanTarget(Integer setCount, List<Reps> sets) {

    /** @param repsMax the top of a range whose bottom is {@code reps}, or null; both null for a set left blank */
    public record Reps(@Min(value = 1, message = "must be 1 or greater") Integer reps, Integer repsMax) {
    }

    /** The sets and reps of a target, whoever's it is, or null when it has neither. */
    static PlanTarget of(Integer setCount, List<TargetValues> sets) {
        List<Reps> reps = sets.stream().allMatch(set -> set.reps() == null) ? List.of()
                : sets.stream().map(set -> new Reps(set.reps(), set.reps() == null ? null : set.repsMax())).toList();
        return orNone(setCount, reps);
    }

    static PlanTarget orNone(Integer setCount, List<Reps> sets) {
        return setCount == null && sets.isEmpty() ? null : new PlanTarget(setCount, sets);
    }

    /**
     * The plan once whoever planned it has saved, from their own target there before and after. What they say is the
     * plan's; what they no longer say is taken out of it; what they never said (a copy's, from its creator) stays.
     */
    public static PlanTarget after(PlanTarget plan, PlanTarget before, PlanTarget now) {
        Integer count = now != null && now.setCount != null ? now.setCount
                : plan == null || before != null && before.setCount != null ? null : plan.setCount;
        List<Reps> sets = now != null && !now.sets.isEmpty() ? now.sets
                : plan == null || before != null && !before.sets.isEmpty() ? List.of() : plan.sets;
        return orNone(count, sets);
    }

    /** As a target to save for somebody, with no weight in it. */
    @JsonIgnore
    List<TargetValues> values() {
        return sets.stream().map(set -> new TargetValues(null, set.reps(), set.repsMax(), null)).toList();
    }

    /**
     * As one word, to compare two and to send in a list of changes, or null for none: "4x6-8", "3x12,10,8", "3x",
     * "x10". A timed routine has rounds, so the number of sets isn't said there.
     */
    static String text(PlanTarget plan, boolean timed) {
        if (plan == null || timed && plan.sets.isEmpty()) {
            return null;
        }
        return (plan.setCount == null || timed ? "" : plan.setCount) + "x" + plan.sets.stream()
                .map(set -> Objects.toString(set.reps, "") + (set.repsMax == null ? "" : "-" + set.repsMax))
                .collect(Collectors.joining(","));
    }
}
