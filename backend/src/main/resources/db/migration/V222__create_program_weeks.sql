-- A program week's name and short note: "Easy week", "Leave two reps in the tank". A row only for a week that
-- has one of them, so a program without them is as it was. Weeks count from 1, as in program_workouts.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'program_weeks')
BEGIN
    CREATE TABLE program_weeks (
        id          BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        program_id  BIGINT        NOT NULL,
        week        INT           NOT NULL,
        name        NVARCHAR(40)  NULL,
        note        NVARCHAR(200) NULL,
        CONSTRAINT FK_program_weeks_program FOREIGN KEY (program_id)
            REFERENCES programs(id) ON DELETE CASCADE,
        CONSTRAINT UX_program_weeks UNIQUE (program_id, week)
    );
END
GO
