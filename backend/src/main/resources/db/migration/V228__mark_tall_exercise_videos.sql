-- Whether a how-to video is taller than it is wide (a YouTube Short), so the app gives it a tall player instead of
-- a thin strip between two black bars. Set when somebody adds a video to an exercise of their own; every library
-- video is wide, which the default says.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('exercise_videos') AND name = 'is_tall')
BEGIN
    ALTER TABLE exercise_videos ADD is_tall BIT NOT NULL CONSTRAINT DF_exercise_videos_is_tall DEFAULT 0;
END
GO
