-- YouTube videos Huddle has turned off, from the admin portal. One row hides the video on every exercise that has it, in
-- every household and in the library, and stops anybody adding it again. Taking the row away brings it back: nothing on
-- the exercises themselves changes.
--
-- A YouTube id is case-sensitive ("dQw4..." and "dqw4..." are two videos), and the database's own collation isn't, so
-- the column has a binary one.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'turned_off_videos')
BEGIN
    CREATE TABLE turned_off_videos (
        video_id           NVARCHAR(11) COLLATE Latin1_General_100_BIN2 NOT NULL
            CONSTRAINT PK_turned_off_videos PRIMARY KEY
            CONSTRAINT CK_turned_off_videos_video_id CHECK (LEN(video_id) = 11),
        turned_off_at      DATETIME2    NOT NULL,
        turned_off_by      NVARCHAR(255) NOT NULL
    );
END
GO
