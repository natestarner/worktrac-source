-- reps_not_recorded: the routine review saved the set with no reps anyone knew (Nate, Dec 11: "I
-- don't want to require it to be able to record their routine/workout"). The set is stored with reps
-- 0, which here means "unknown", not a failed set, exactly as weight_not_recorded (V145) marks an
-- unknown weight. Records and volume skip the set; it still counts as a set and a workout. Null on
-- every set before this and on every set not saved that way. A History edit that gives the set reps
-- clears it (WorkoutSet#repsRecorded).
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('workout_sets') AND name = 'reps_not_recorded')
BEGIN
    ALTER TABLE workout_sets ADD reps_not_recorded BIT NULL;
END
GO

-- WorkoutSet maps the new column, so the two covering indexes carry it, as V146 did for V145's
-- columns (StatsCostTest, HistorySyncCostTest: a mapped column missing here is a key lookup per row).
-- Each keeps its key and every column it had; only the INCLUDE list grows.
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workout_sets_person_id_exercise_id')
BEGIN
    DROP INDEX IX_workout_sets_person_id_exercise_id ON workout_sets;
END

CREATE INDEX IX_workout_sets_person_id_exercise_id
    ON workout_sets(person_id, exercise_id)
    INCLUDE (session_id, weight, reps, duration_seconds, unit, created_at, rest_seconds, client_key, import_batch_id,
             routine_run_id, routine_step_id, elapsed_seconds, clock_timed, weight_not_recorded, reps_not_recorded);

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workout_sets_person_id_session_id')
BEGIN
    DROP INDEX IX_workout_sets_person_id_session_id ON workout_sets;
END

CREATE INDEX IX_workout_sets_person_id_session_id
    ON workout_sets(person_id, session_id)
    INCLUDE (exercise_id, row_version, weight, reps, duration_seconds, unit, created_at, rest_seconds, client_key,
             import_batch_id, routine_run_id, routine_step_id, elapsed_seconds, clock_timed, weight_not_recorded,
             reps_not_recorded);
