-- The time zone of the device a workout was recorded on, as its IANA name ('America/New_York'). started_at
-- stays the UTC instant; the two together say what the clock on the wall read, which an instant alone can't.
-- The name and not an offset, because an offset is only right until the next daylight saving change.
--
-- Set once, when the workout is created, and never changed. Null on every workout before this, on one
-- recorded by an app that doesn't send it, and where the name wasn't one we know: never guessed, never
-- filled in later. Nothing is worked out from it yet (docs/architecture/data-model-reference.md, "A workout's
-- time zone").
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('workout_sessions') AND name = 'time_zone')
BEGIN
    ALTER TABLE workout_sessions ADD time_zone NVARCHAR(64) NULL;
END
GO

-- The covering indexes carry every column their readers load, so both gain it (V136 has the reason). Each keeps
-- its key and the columns it had. DROP_EXISTING swaps each in place, so neither is ever missing.
CREATE INDEX IX_workout_sessions_person_id_started_at
    ON workout_sessions(person_id, started_at)
    INCLUDE (row_version, ended_at, manual, last_activity_at, created_at, import_batch_id, routine_name, time_zone)
    WITH (DROP_EXISTING = ON);

CREATE INDEX IX_workout_sessions_person_id
    ON workout_sessions(person_id)
    INCLUDE (started_at, ended_at, last_activity_at, manual, created_at, import_batch_id, routine_name, time_zone)
    WITH (DROP_EXISTING = ON);
GO
