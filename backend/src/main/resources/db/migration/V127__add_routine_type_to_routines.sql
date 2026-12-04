-- Timed routines (Dec 2026): a routine is either an ordinary lifting routine ('standard', every
-- routine that exists today) or a 'timed' one that a full-screen player runs step by step.
--
-- NOT NULL with a constant default, so every existing routine reads 'standard' without an UPDATE
-- (SQL Server adds a constant default as metadata only). Nothing about a standard routine changes:
-- its editor, its Log screen flow and its request shape are exactly what they were.
--
-- ⚠️ An older app build does not know this column exists and sends routine saves without it.
-- RoutineService treats a request with no routineType as one from such a build and KEEPS the
-- routine's type rather than resetting it -- see RoutineService.update and LegacyStepCarryOver.
-- The CHECK lists the values this server understands; a new type is one more value here, in
-- Routine.java and in the client's utils/timedRoutine.js.
IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('routines') AND name = 'routine_type'
)
BEGIN
    ALTER TABLE routines
        ADD routine_type NVARCHAR(20) NOT NULL
            CONSTRAINT DF_routines_routine_type DEFAULT 'standard' WITH VALUES;
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_routines_routine_type')
BEGIN
    ALTER TABLE routines WITH CHECK ADD CONSTRAINT CK_routines_routine_type
        CHECK (routine_type IN ('standard', 'timed'));
END;
