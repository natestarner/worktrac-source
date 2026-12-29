-- Which shared exercise one of a household's own came from: the exercise somebody else made, in a routine or a program
-- added from a link. It is how "Update my copy" knows whose picture, video and muscles to take, and how adding a second
-- routine with the same exercise finds the one already there after its creator has renamed it.
--
--   source_exercise_id  a SOFT reference, as routine_exercises' source step is: the creator deleting theirs must
--                       never touch a copy, and a row whose source has gone is never read.
--   link                'follows'  Add made this exercise, and the person hasn't changed it: an update takes the
--                                  creator's picture, video, muscles and type.
--                       'fills'    they had this exercise already: only a picture or a video it lacks is filled in.
--                       'own'      they have changed it themselves, so it is theirs.
--   video_from_share    whether the video on it now came with a share, not from this household: it can be reported.
--
-- A table of its own, not columns on exercises: any write there moves its row_version, and every device would download
-- its History again. An exercise added before this has no row, which reads as 'fills'.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'exercise_sources')
BEGIN
    CREATE TABLE exercise_sources (
        exercise_id        BIGINT       NOT NULL CONSTRAINT PK_exercise_sources PRIMARY KEY,
        source_exercise_id BIGINT       NOT NULL,
        link               NVARCHAR(10) NOT NULL
            CONSTRAINT CK_exercise_sources_link CHECK (link IN ('follows', 'fills', 'own')),
        video_from_share   BIT          NOT NULL CONSTRAINT DF_exercise_sources_video_from_share DEFAULT 0,
        CONSTRAINT FK_exercise_sources_exercise FOREIGN KEY (exercise_id)
            REFERENCES exercises(id) ON DELETE CASCADE
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_exercise_sources_source')
BEGIN
    CREATE INDEX IX_exercise_sources_source ON exercise_sources (source_exercise_id);
END
GO
