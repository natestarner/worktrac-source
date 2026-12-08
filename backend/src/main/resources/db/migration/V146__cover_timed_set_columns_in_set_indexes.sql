-- WorkoutSet now maps elapsed_seconds, clock_timed and weight_not_recorded (V145). The two covering
-- indexes on workout_sets carry every column their readers load -- History's sync and StatsService's
-- whole-entity loads -- so each gains the new ones, exactly as V136 did for the routine-run columns.
-- Without them those loads go back to a key lookup per row, which HistorySyncCostTest and
-- StatsCostTest refuse (backend-core.md: "Add a column -> add it to the index in a new migration").
--
-- Each index keeps its key and every column it had; only the INCLUDE list grows. DROP + CREATE
-- because an INCLUDE list cannot be altered in place. workout_sessions is untouched (no new column).
--
-- Deploy note: V136's rebuild of these two took minutes on lower; the startup probe must allow it.

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workout_sets_person_id_exercise_id')
BEGIN
    DROP INDEX IX_workout_sets_person_id_exercise_id ON workout_sets;
END

CREATE INDEX IX_workout_sets_person_id_exercise_id
    ON workout_sets(person_id, exercise_id)
    INCLUDE (session_id, weight, reps, duration_seconds, unit, created_at, rest_seconds, client_key, import_batch_id,
             routine_run_id, routine_step_id, elapsed_seconds, clock_timed, weight_not_recorded);

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workout_sets_person_id_session_id')
BEGIN
    DROP INDEX IX_workout_sets_person_id_session_id ON workout_sets;
END

CREATE INDEX IX_workout_sets_person_id_session_id
    ON workout_sets(person_id, session_id)
    INCLUDE (exercise_id, row_version, weight, reps, duration_seconds, unit, created_at, rest_seconds, client_key,
             import_batch_id, routine_run_id, routine_step_id, elapsed_seconds, clock_timed, weight_not_recorded);
