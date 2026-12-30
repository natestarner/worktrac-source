-- Who is doing, or has done, a program: one row per person and program, kept when they stop so coming back
-- carries on where they were.
--
--   ended_at        when they stopped; NULL while it is their program now. One at a time per person is the
--                   service's rule (ProgramService#start), not a constraint
--   training_days   the days of the week they train, one bit each, Monday 1 to Sunday 64; NULL is not set
--
-- person_id is a SOFT reference, like routine_step_targets.person_id (V139): a second cascading path from
-- people is refused. PersonRemovalService deletes the rows.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'program_people')
BEGIN
    CREATE TABLE program_people (
        id            BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        program_id    BIGINT    NOT NULL,
        person_id     BIGINT    NOT NULL,
        started_at    DATETIME2 NOT NULL,
        ended_at      DATETIME2 NULL,
        training_days TINYINT   NULL,
        CONSTRAINT FK_program_people_program FOREIGN KEY (program_id)
            REFERENCES programs(id) ON DELETE CASCADE,
        CONSTRAINT UX_program_people UNIQUE (program_id, person_id)
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_program_people_person' AND object_id = OBJECT_ID('program_people'))
BEGIN
    CREATE INDEX IX_program_people_person ON program_people(person_id);
END
GO
