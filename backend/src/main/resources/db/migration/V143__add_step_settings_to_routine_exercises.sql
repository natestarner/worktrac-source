-- Timed routines (phase 3): the settings a timed routine's step shares with everyone doing it. What is
-- personal (each person's weight and reps) stays in routine_step_targets (V139); what everyone shares
-- lives here, on the step.
--
-- step_mode           'countdown' counts down and moves on by itself; 'until_done' shows the target and
--                     waits for a tap. NULL on every step that has never been in a timed routine; the
--                     app fills in a default the moment the step is in one.
-- duration_seconds    the countdown's time. NULL is "no time set yet": the builder's amber "Set time",
--                     and a start that runs the step as Until done. Kept on an Until done step too, so
--                     switching back loses nothing.
-- rest_after_seconds  the pause after this step, drawn as its own "Rest 0:30" row. NULL or 0 is none.
--                     Stored on the step rather than as a Rest exercise, which would show up in the
--                     picker, History and records.
-- note                the step note ("Easy pace", "Incline 6"): one step of one routine, written by whoever
--                     manages it, shown to everyone doing that step. Not the exercise note
--                     (person_exercise.note) or a session note (session_exercise_notes).
--
-- One row is one set, so there is no sets count and no rest between sets: doing an exercise twice is
-- two steps (the builder's Duplicate).
--
-- All nullable and additive: no existing row is rewritten, and a routine whose Timed switch is off
-- keeps these, hidden, so turning it back on loses nothing. An older app build that saves a routine
-- sends none of them, and RoutineService keeps what a kept step already has.
--
-- The upper bounds are the app's min:sec wheel (59:59); a longer step would need the wheel to grow
-- first.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'step_mode')
BEGIN
    ALTER TABLE routine_exercises ADD step_mode NVARCHAR(12) NULL;
END

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'duration_seconds')
BEGIN
    ALTER TABLE routine_exercises ADD duration_seconds INT NULL;
END

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'rest_after_seconds')
BEGIN
    ALTER TABLE routine_exercises ADD rest_after_seconds INT NULL;
END

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'note')
BEGIN
    ALTER TABLE routine_exercises ADD note NVARCHAR(200) NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_routine_exercises_step_mode')
BEGIN
    ALTER TABLE routine_exercises
        ADD CONSTRAINT CK_routine_exercises_step_mode CHECK (step_mode IS NULL OR step_mode IN (N'countdown', N'until_done'));
END

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_routine_exercises_duration')
BEGIN
    ALTER TABLE routine_exercises
        ADD CONSTRAINT CK_routine_exercises_duration CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 3599);
END

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_routine_exercises_rest_after')
BEGIN
    ALTER TABLE routine_exercises
        ADD CONSTRAINT CK_routine_exercises_rest_after CHECK (rest_after_seconds IS NULL OR rest_after_seconds BETWEEN 0 AND 3599);
END
GO
