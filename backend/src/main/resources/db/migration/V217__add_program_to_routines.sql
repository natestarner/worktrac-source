-- A routine that lives only inside a program: made there, or copied in when the program was added from a
-- link. It is not on anybody's Routines list and not counted against their limit; otherwise it is a
-- routine like any other (steps, targets, runs, reports).
--
-- NULL for every routine that exists today and for every one on a Routines list, so nothing changes.
-- NO ACTION for the reason program_workouts.routine_id is; ProgramService deletes a program's own routines
-- with it.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routines') AND name = 'program_id')
BEGIN
    ALTER TABLE routines ADD program_id BIGINT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_routines_program')
BEGIN
    ALTER TABLE routines
        ADD CONSTRAINT FK_routines_program FOREIGN KEY (program_id) REFERENCES programs(id);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_routines_program' AND object_id = OBJECT_ID('routines'))
BEGIN
    CREATE INDEX IX_routines_program ON routines(program_id) WHERE program_id IS NOT NULL;
END
GO
