-- What somebody did in a program, in the order they did it. Only ever added to: taking something back is
-- another entry. The app reads them oldest first and works out what is done and what is next.
--
--   client_key          made by the device, UNIQUE, so a queued entry sent twice is saved once. A finished
--                       workout's is its routine run's key
--   kind                DONE, SKIPPED, UNDONE (the workout is open again) or GO_TO (carry on from this
--                       week: repeat a week, jump to another, start over)
--   lap                 which time around the program, from 1
--   week                GO_TO only
--   program_workout_id  the others only. A SOFT reference: what was done outlives the workout being taken
--                       out of the program, under routine_name
--   happened_at         the device's time, which may be long before created_at
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'program_entries')
BEGIN
    CREATE TABLE program_entries (
        id                 BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        program_person_id  BIGINT        NOT NULL,
        client_key         NVARCHAR(64)  NOT NULL,
        kind               NVARCHAR(10)  NOT NULL,
        lap                INT           NOT NULL,
        week               INT           NULL,
        program_workout_id BIGINT        NULL,
        routine_name       NVARCHAR(200) NULL,
        happened_at        DATETIME2     NOT NULL,
        created_at         DATETIME2     NOT NULL,
        CONSTRAINT FK_program_entries_person FOREIGN KEY (program_person_id)
            REFERENCES program_people(id) ON DELETE CASCADE,
        CONSTRAINT UX_program_entries_client_key UNIQUE (client_key)
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_program_entries_person' AND object_id = OBJECT_ID('program_entries'))
BEGIN
    CREATE INDEX IX_program_entries_person ON program_entries(program_person_id, happened_at);
END
GO
