-- WorkoutSet maps V195's column, so the two covering indexes carry it, as V179 did for distance
-- (StatsCostTest, HistorySyncCostTest: a mapped column missing here is a key lookup per row). Each
-- keeps its key and every column it had; only the INCLUDE list grows.
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workout_sets_person_id_exercise_id')
BEGIN
    DROP INDEX IX_workout_sets_person_id_exercise_id ON workout_sets;
END

CREATE INDEX IX_workout_sets_person_id_exercise_id
    ON workout_sets(person_id, exercise_id)
    INCLUDE (session_id, weight, reps, duration_seconds, unit, created_at, rest_seconds, client_key, import_batch_id,
             routine_run_id, routine_step_id, elapsed_seconds, clock_timed, weight_not_recorded, reps_not_recorded,
             distance, distance_unit, warmup);

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workout_sets_person_id_session_id')
BEGIN
    DROP INDEX IX_workout_sets_person_id_session_id ON workout_sets;
END

CREATE INDEX IX_workout_sets_person_id_session_id
    ON workout_sets(person_id, session_id)
    INCLUDE (exercise_id, row_version, weight, reps, duration_seconds, unit, created_at, rest_seconds, client_key,
             import_batch_id, routine_run_id, routine_step_id, elapsed_seconds, clock_timed, weight_not_recorded,
             reps_not_recorded, distance, distance_unit, warmup);
