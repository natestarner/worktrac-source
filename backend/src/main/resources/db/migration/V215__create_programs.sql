-- Programs (Dec 2026): routines arranged over several weeks, followed in order.
--
-- What is stored is only facts: what the program holds (here and program_workouts), who is doing it
-- (program_people) and what they did (program_entries). Which workout is NEXT is never stored: the app
-- works it out from those, so the rule for it can change without converting anyone's program.
--
--   times_around          how many times the whole program is done; 1 is once through
--   is_family             the household shares it. Then person_id is the account's primary person, as for
--                         routines (V138, V175), and every routine in it is Family too
--   created_by_user_id    the LOGIN that made it, for who may change a Family one. NO ACTION, and cleared
--                         before a login is deleted, exactly as on routines (V138)
--   share_code to edited_since_copy
--                         the same eight columns, with the same meanings, as a routine's (V153):
--                         the link it is shared under, and what a copy remembers about its source.
--                         source_program_id has NO foreign key: a copy outlives what it was copied from
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'programs')
BEGIN
    CREATE TABLE programs (
        id                       BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        person_id                BIGINT        NOT NULL,
        name                     NVARCHAR(200) NOT NULL,
        note                     NVARCHAR(500) NULL,
        times_around             INT           NOT NULL CONSTRAINT DF_programs_times_around DEFAULT 1,
        is_family                BIT           NOT NULL CONSTRAINT DF_programs_is_family DEFAULT 0,
        created_by_user_id       BIGINT        NULL,
        created_at               DATETIME2     NOT NULL,
        share_code               NVARCHAR(10)  NULL,
        shared_at                DATETIME2     NULL,
        version                  INT           NOT NULL CONSTRAINT DF_programs_version DEFAULT 1,
        source_program_id        BIGINT        NULL,
        source_name              NVARCHAR(100) NULL,
        source_version           INT           NULL,
        update_dismissed_version INT           NULL,
        edited_since_copy        BIT           NOT NULL CONSTRAINT DF_programs_edited_since_copy DEFAULT 0,
        CONSTRAINT FK_programs_person FOREIGN KEY (person_id)
            REFERENCES people(id) ON DELETE CASCADE,
        CONSTRAINT FK_programs_created_by FOREIGN KEY (created_by_user_id)
            REFERENCES users(id)
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_programs_person' AND object_id = OBJECT_ID('programs'))
BEGIN
    CREATE INDEX IX_programs_person ON programs(person_id);
END
GO

-- A login being deleted looks its programs up by this.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_programs_created_by' AND object_id = OBJECT_ID('programs'))
BEGIN
    CREATE INDEX IX_programs_created_by ON programs(created_by_user_id) WHERE created_by_user_id IS NOT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_programs_share_code' AND object_id = OBJECT_ID('programs'))
BEGIN
    CREATE UNIQUE INDEX UX_programs_share_code ON programs(share_code) WHERE share_code IS NOT NULL;
END
GO
