-- Which routine run a set was logged in, and which of the routine's steps it was logged at.
--
-- Both null for every set that exists today and for every set logged outside a routine, which is the
-- default and stays it. A set logged while a routine runs carries the run; it carries the step only
-- when it was logged at the routine's current step (a set logged off-script, from the picker, is in
-- the run but at no step).
--
-- routine_run_id has a foreign key, NO ACTION: a run is only ever deleted with its person, and a
-- person's sets go in the same statement through workout_sessions' cascade, so the check passes at
-- the statement's end -- the same arrangement as FK_workout_sets_person (V13).
--
-- routine_step_id is a SOFT reference to routine_exercises.id, deliberately with no foreign key:
-- editing a routine removes the steps taken out of it, and the sets logged at them are history that
-- must stay. Steps keep their id across saves (RoutineService.update), so a set stays with its step
-- when the routine is reordered.
--
-- ⚠️ THE GO IS LOAD-BEARING: the constraint and index below name the new columns, and SQL Server
-- compiles a whole batch before running any of it.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('workout_sets') AND name = 'routine_run_id')
BEGIN
    ALTER TABLE workout_sets ADD routine_run_id BIGINT NULL;
END

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('workout_sets') AND name = 'routine_step_id')
BEGIN
    ALTER TABLE workout_sets ADD routine_step_id BIGINT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_workout_sets_routine_run')
BEGIN
    ALTER TABLE workout_sets ADD CONSTRAINT FK_workout_sets_routine_run
        FOREIGN KEY (routine_run_id) REFERENCES routine_runs(id);
END

-- A routine's report reads its runs' sets. Filtered: almost every set is in no run.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workout_sets_routine_run_id' AND object_id = OBJECT_ID('workout_sets'))
BEGIN
    CREATE INDEX IX_workout_sets_routine_run_id
        ON workout_sets(routine_run_id)
        INCLUDE (routine_step_id, exercise_id, weight, reps, duration_seconds, unit, created_at, person_id)
        WHERE routine_run_id IS NOT NULL;
END
