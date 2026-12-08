-- What a timed routine's review saves beside a set's weight and reps (phase 5). All three are null
-- on every set before this and on every set not saved from a timed routine.
--
-- elapsed_seconds: how long a REP step took ("every timed set saves its time"). A separate column,
--   not duration_seconds, on purpose: every build reads a set with duration_seconds as a HOLD
--   (ranked by seconds, shown as a time, its reps hidden), so a squat set carrying one would show
--   as a hold on every installed build that predates this. A Time exercise's time stays in
--   duration_seconds, as always.
-- clock_timed: the time was set by a Countdown, not chosen by the person, so it never counts toward
--   Longest time (its load still counts toward Heaviest load held).
-- weight_not_recorded: the person had no weight to use, so the set was saved with weight 0, which
--   here means "unknown", not bodyweight. Records and volume skip the set; it still counts as a set
--   and a workout.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('workout_sets') AND name = 'elapsed_seconds')
BEGIN
    ALTER TABLE workout_sets ADD elapsed_seconds INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('workout_sets') AND name = 'clock_timed')
BEGIN
    ALTER TABLE workout_sets ADD clock_timed BIT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('workout_sets') AND name = 'weight_not_recorded')
BEGIN
    ALTER TABLE workout_sets ADD weight_not_recorded BIT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_workout_sets_elapsed_seconds')
BEGIN
    ALTER TABLE workout_sets ADD CONSTRAINT CK_workout_sets_elapsed_seconds
        CHECK (elapsed_seconds IS NULL OR elapsed_seconds >= 1);
END
GO
