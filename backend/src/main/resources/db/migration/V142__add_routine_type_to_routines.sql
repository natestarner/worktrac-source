-- Timed routines (phase 3 of the timed and family routines plan): a routine's type.
--
-- 'standard' is every routine that exists today and every one built without the Timed switch: one
-- person's (or the family's) list of exercises, run the way it always has been. 'timed' is a routine
-- whose steps carry their own settings (V143): Countdown or Until done, a time, rest after, a step
-- note, and whose page shows everyone's own targets.
--
-- A TYPE, not a flag, deliberately (unlike is_family, V138): Family is a property any kind of routine
-- can have; Timed is what kind of routine it is, and the player and its review (phases 4 and 5) are
-- its own code. A later kind is one more value in the CHECK.
--
-- Default 'standard', so every existing row stays exactly what it is. Adding a NOT NULL column with a
-- default is a metadata change on SQL Server: no row is rewritten. routines carries no row_version, so
-- History's fingerprints are not involved either.
--
-- Turning Timed on is refused for a household without early access to it (RoutineService); a request
-- from an older app build sends no type at all, and the server then keeps the routine's own.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routines') AND name = 'routine_type')
BEGIN
    ALTER TABLE routines ADD routine_type NVARCHAR(10) NOT NULL
        CONSTRAINT DF_routines_routine_type DEFAULT N'standard';
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_routines_routine_type')
BEGIN
    ALTER TABLE routines
        ADD CONSTRAINT CK_routines_routine_type CHECK (routine_type IN (N'standard', N'timed'));
END
GO
