-- The sets and reps a routine was planned with (Nate, 2026-12-28: "Yes, show them as the target"), kept on its steps
-- apart from anybody's own targets, for a family, a shared link and Explore. Never a weight: there is no column for one.
--
-- The first set's reps are routine_exercises.target_reps and target_reps_max, as they have been for a Family routine
-- since V175 and V221. New: how many sets, and a row for each later set where they differ (positions 2 and up, as in
-- routine_step_target_sets, V176).
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'target_set_count')
BEGIN
    ALTER TABLE routine_exercises ADD target_set_count INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_exercise_sets')
BEGIN
    CREATE TABLE routine_exercise_sets (
        id                   BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        routine_exercise_id  BIGINT NOT NULL,
        position             INT    NOT NULL,
        target_reps          INT    NULL,
        target_reps_max      INT    NULL,
        CONSTRAINT FK_routine_exercise_sets_step FOREIGN KEY (routine_exercise_id)
            REFERENCES routine_exercises(id) ON DELETE CASCADE,
        CONSTRAINT UX_routine_exercise_sets_place UNIQUE (routine_exercise_id, position),
        CONSTRAINT CK_routine_exercise_sets_position CHECK (position >= 2)
    );
END
GO

-- Whether the link shows them. The share sheet used to promise "Not your history or targets", so every link sent
-- before this, and one made by an app from before it, stays without.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routines') AND name = 'share_has_targets')
BEGIN
    ALTER TABLE routines ADD share_has_targets BIT NOT NULL CONSTRAINT DF_routines_share_has_targets DEFAULT 0;
END
GO
