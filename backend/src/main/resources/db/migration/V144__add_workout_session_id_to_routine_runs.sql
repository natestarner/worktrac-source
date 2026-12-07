-- The workout a routine run belongs to (phase 5).
--
-- Starting a timed routine starts the workout too (POST /sessions/live/start), and the run's sets
-- are saved later, from the review -- minutes later, or days later for a review left unsaved on the
-- device. Without this, those sets would land in whatever workout is live when they arrive, so a
-- routine done on Monday and saved on Wednesday would join Wednesday's workout. The run remembers
-- its workout, and every set saved into the run goes there (WorkoutSetService#sessionForSet).
--
-- A soft reference, like routine_id: no foreign key. workout_sessions already reaches people by a
-- cascading path and routine_runs.person_id cascades too, and a deleted workout must simply leave
-- the run pointing at nothing (the next set opens a workout as it always did). Null for every run
-- before this and every run that is not timed.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_runs') AND name = 'workout_session_id')
BEGIN
    ALTER TABLE routine_runs ADD workout_session_id BIGINT NULL;
END
GO
