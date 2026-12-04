package com.worktrac.backend.routine;

/**
 * What one step of a timed routine prescribes beyond its weight/reps target (V128): how it runs, for
 * how long, the rest after it, and a short cue.
 *
 * <p>Every field null is "not set", which is every routine step that existed before timed routines.
 * A standard routine never reads these; they are kept, hidden, when a routine is switched to
 * standard so that switching back loses nothing.
 *
 * <p>⚠️ <b>ONE value object on purpose.</b> These fields travel together everywhere: an update that
 * keeps them for an older app build ({@link LegacyStepCarryOver}), a copy onto someone else, the
 * DTO. When cardio targets arrive (distance, calories, incline, speed) they are added HERE, and every
 * one of those paths carries them with no further change. Adding one as a loose field on
 * {@code RoutineExercise} instead is how an older build's save would start wiping it.
 *
 * @param stepMode              {@link #MODE_TIMED}, {@link #MODE_OPEN}, or null (not configured: the
 *                              editor flags the step and the player runs it as open)
 * @param targetDurationSeconds the countdown for a timed step; 1..86400
 * @param restAfterSeconds      rest after this step; null and 0 both mean none; 0..3600
 * @param targetNote            a short cue ("level 8", "easy pace"); blank is stored as null
 */
public record StepPlan(String stepMode, Integer targetDurationSeconds, Integer restAfterSeconds,
                       String targetNote) {

    public static final String MODE_TIMED = "timed";
    public static final String MODE_OPEN = "open";

    public static final StepPlan NONE = new StepPlan(null, null, null, null);

    public StepPlan {
        targetNote = targetNote == null || targetNote.isBlank() ? null : targetNote.trim();
    }

    public static StepPlan of(RoutineExerciseRequest request) {
        return new StepPlan(request.stepMode(), request.targetDurationSeconds(), request.restAfterSeconds(),
                request.targetNote());
    }
}
