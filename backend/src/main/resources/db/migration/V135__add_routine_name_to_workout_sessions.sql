-- The routine a workout was done from, for History's routine line ("Push Day · 52 min").
--
-- Null for every workout that exists today and every one done without a routine. Stamped by the
-- server when the first set of a routine run lands in the workout, and never changed after, so it
-- reads as what was done: renaming or deleting the routine later leaves History alone. A workout
-- with more than one routine in it names the first.
--
-- On the session row rather than read from routine_runs, because History's fingerprint covers the
-- rows History reads (backend-core.md, History sync): the session's own row_version already moves
-- when this is written, so no new table enters History or its fingerprint.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('workout_sessions') AND name = 'routine_name')
BEGIN
    ALTER TABLE workout_sessions ADD routine_name NVARCHAR(200) NULL;
END
