package com.worktrac.backend.routine;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/**
 * A routine's report: how often it has been done, by whom, how long it takes, and each step over
 * time. Built from the person's own runs of the routine (only runs with at least one set count).
 *
 * <p>{@code runs} and each step's {@code points} are the most recent {@link #RECENT_RUNS} runs,
 * oldest first, so a client can draw them left to right. A step's points are only the runs in which
 * that step was logged, matched by the step's stable id -- so reordering the routine keeps each
 * step's history with it, and a step added later simply starts with fewer points.
 *
 * <p>{@code others}: everyone else this login may see who has this routine -- a copy of it, or a Family
 * routine they have done -- whether or not they have done it yet. A trainer never does the routines
 * they hand out, so the person's own runs alone read "Not done yet" when a client had.
 */
public record RoutineReportDto(Long routineId, String name, int timesDone, Instant lastDoneAt,
                               List<String> people, Long averageSeconds, List<Run> runs, List<Step> steps,
                               List<Other> others) {

    public static final int RECENT_RUNS = 12;

    /** One run: when it started, how long it took (null when there is nothing to measure), its set count. */
    public record Run(Instant startedAt, Long seconds, int sets) {
    }

    /**
     * Somebody else with this routine. {@code lastDoneAt} is null until they do it;
     * {@code exercisesDone} of {@code exercises} is how much of it their latest run covered, null when
     * that run is outside the Free-tier window.
     */
    public record Other(Long personId, String name, int timesDone, Instant lastDoneAt, Integer exercisesDone,
                        int exercises) {
    }

    /** One exercise done at a step; {@code insteadOf} names the step's own when it was another (V183). */
    public record Step(Long stepId, Long exerciseId, String exerciseName, boolean timed, List<Point> points,
                       String insteadOf) {
    }

    /** A step's best set in one run (the heaviest, then most reps; for a Time exercise the longest). */
    public record Point(Instant startedAt, BigDecimal weight, int reps, Integer durationSeconds, String unit,
                        int sets) {
    }
}
