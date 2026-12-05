-- WorkoutSet now maps routine_run_id and routine_step_id (V134), and WorkoutSession maps
-- routine_name (V135). The covering indexes V83 and V84 built carry every column their readers
-- load -- History's sync, and StatsService's whole-entity loads -- so each gains the new ones.
-- Without them those loads go back to a key lookup per row, which HistorySyncCostTest and
-- StatsCostTest refuse (backend-core.md: "Add a column -> add it to the index in a new migration").
--
-- Every index keeps its key and exactly the columns it had; only the INCLUDE list grows. DROP +
-- CREATE because an INCLUDE list cannot be altered in place.

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workout_sets_person_id_exercise_id')
BEGIN
    DROP INDEX IX_workout_sets_person_id_exercise_id ON workout_sets;
END

CREATE INDEX IX_workout_sets_person_id_exercise_id
    ON workout_sets(person_id, exercise_id)
    INCLUDE (session_id, weight, reps, duration_seconds, unit, created_at, rest_seconds, client_key, import_batch_id,
             routine_run_id, routine_step_id);

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workout_sets_person_id_session_id')
BEGIN
    DROP INDEX IX_workout_sets_person_id_session_id ON workout_sets;
END

CREATE INDEX IX_workout_sets_person_id_session_id
    ON workout_sets(person_id, session_id)
    INCLUDE (exercise_id, row_version, weight, reps, duration_seconds, unit, created_at, rest_seconds, client_key,
             import_batch_id, routine_run_id, routine_step_id);

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workout_sessions_person_id_started_at')
BEGIN
    DROP INDEX IX_workout_sessions_person_id_started_at ON workout_sessions;
END

CREATE INDEX IX_workout_sessions_person_id_started_at
    ON workout_sessions(person_id, started_at)
    INCLUDE (row_version, ended_at, manual, last_activity_at, created_at, import_batch_id, routine_name);

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workout_sessions_person_id')
BEGIN
    DROP INDEX IX_workout_sessions_person_id ON workout_sessions;
END

CREATE INDEX IX_workout_sessions_person_id
    ON workout_sessions(person_id)
    INCLUDE (started_at, ended_at, last_activity_at, manual, created_at, import_batch_id, routine_name);
