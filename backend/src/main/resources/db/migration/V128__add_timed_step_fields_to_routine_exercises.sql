-- What a step of a timed routine prescribes beyond the V77 weight/reps target. One routine_exercises
-- row is one step and, in a timed routine, exactly ONE set (Nate, 2026-12-03): to do an exercise
-- twice it is in the routine twice. So there is no sets count and no rest between sets, only rest
-- AFTER the step.
--
-- ⚠️ EVERY COLUMN IS NULLABLE AND ADDITIVE, like V77. NULL is "not set", which is every row that
-- exists today. A standard routine never reads these; switching a routine to standard keeps them
-- (hidden), so switching back loses nothing.
--
-- Room for cardio, on purpose: distance, calories, incline and speed targets will be more nullable
-- columns beside these (and more optional fields on the request), never a reinterpretation of one
-- of these. Nothing here is a "metric" bag that a later field would have to be migrated out of.
--
--   step_mode               'timed' (counts down, moves on by itself) or 'open' (shows the target
--                           and waits for Done; Apple Watch's "Open" step). NULL = not configured
--                           yet; the editor flags it and the player runs it as 'open'.
--   target_duration_seconds the countdown for a timed step (also a hold's target time).
--   rest_after_seconds      rest the player counts down after this step. NULL and 0 both mean none.
--   target_note             a short cue shown with the step ("level 8", "easy pace").
--
-- The GO separators matter: a CHECK naming a column ADDed earlier in the same batch fails to compile
-- (see V77's header).
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'step_mode')
    ALTER TABLE routine_exercises ADD step_mode NVARCHAR(10) NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'target_duration_seconds')
    ALTER TABLE routine_exercises ADD target_duration_seconds INT NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'rest_after_seconds')
    ALTER TABLE routine_exercises ADD rest_after_seconds INT NULL;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'target_note')
    ALTER TABLE routine_exercises ADD target_note NVARCHAR(200) NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_routine_exercises_step_mode')
    ALTER TABLE routine_exercises WITH CHECK ADD CONSTRAINT CK_routine_exercises_step_mode
        CHECK (step_mode IS NULL OR step_mode IN ('timed', 'open'));
GO

-- Bounds match RoutineExerciseRequest: a step of up to 24 hours (a long ride), rest of up to an hour.
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_routine_exercises_target_duration')
    ALTER TABLE routine_exercises WITH CHECK ADD CONSTRAINT CK_routine_exercises_target_duration
        CHECK (target_duration_seconds IS NULL OR target_duration_seconds BETWEEN 1 AND 86400);
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_routine_exercises_rest_after')
    ALTER TABLE routine_exercises WITH CHECK ADD CONSTRAINT CK_routine_exercises_rest_after
        CHECK (rest_after_seconds IS NULL OR rest_after_seconds BETWEEN 0 AND 3600);
