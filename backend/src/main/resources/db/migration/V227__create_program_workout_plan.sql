-- The same for one workout of a program: the sets and reps that week was planned with, for everyone doing it. A
-- person's own numbers there stay in program_workout_targets (V223), whose shape this has, less the person and weight.
--
-- routine_step_id is a SOFT reference, for V223's reason. A row for a step no longer in the routine is never read,
-- and goes at the program's next save.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'program_workout_plan')
BEGIN
    CREATE TABLE program_workout_plan (
        id                  BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        program_workout_id  BIGINT NOT NULL,
        routine_step_id     BIGINT NOT NULL,
        position            INT    NOT NULL,
        set_count           INT    NULL,
        target_reps         INT    NULL,
        target_reps_max     INT    NULL,
        CONSTRAINT FK_program_workout_plan_workout FOREIGN KEY (program_workout_id)
            REFERENCES program_workouts(id) ON DELETE CASCADE,
        CONSTRAINT UX_program_workout_plan_place UNIQUE (program_workout_id, routine_step_id, position),
        CONSTRAINT CK_program_workout_plan_position CHECK (position >= 1)
    );
END
GO
