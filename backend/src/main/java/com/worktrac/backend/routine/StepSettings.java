package com.worktrac.backend.routine;

/**
 * What a timed routine's step shares with everyone doing it (V143, phase 3): Countdown or Until done,
 * the countdown's time, the rest after it, and the step note. Personal weight and reps are not here;
 * they live in routine_step_targets ({@link RoutineTargets}).
 *
 * <p>Normalized on the way in, so a step reads one way whatever sent it: a blank note is no note, a
 * rest of 0 is no rest, and an unknown mode is no mode (RoutineExerciseRequest refuses one first).
 * A time is kept on an Until done step, so switching back to Countdown loses nothing.
 */
public record StepSettings(String stepMode, Integer durationSeconds, Integer restAfterSeconds, String note) {

    public static final String COUNTDOWN = "countdown";
    public static final String UNTIL_DONE = "until_done";

    /** A step that has never been in a timed routine. */
    public static final StepSettings NONE = new StepSettings(null, null, null, null);

    public StepSettings {
        stepMode = COUNTDOWN.equals(stepMode) || UNTIL_DONE.equals(stepMode) ? stepMode : null;
        durationSeconds = durationSeconds == null || durationSeconds < 1 ? null : durationSeconds;
        restAfterSeconds = restAfterSeconds == null || restAfterSeconds < 1 ? null : restAfterSeconds;
        note = note == null || note.isBlank() ? null : note.strip();
    }
}
