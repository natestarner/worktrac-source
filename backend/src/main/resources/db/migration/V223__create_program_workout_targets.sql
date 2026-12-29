-- One workout of a program can have its own numbers: a person's sets, reps and weight for each exercise, so
-- the same routine is 3 x 8 at 135 lb in week 1 and 4 x 6 at 145 in week 5. With no rows here the routine's
-- own targets (routine_step_targets) stand, as they do for every program today.
--
-- One row per set, `position` from 1, the first being for every set where there is only it. set_count is on
-- the first. The same shape as routine_run_targets (V181), which keeps what was aimed for on the day.
--
-- person_id and routine_step_id are SOFT references: SQL Server refuses a second cascading path from people
-- (through routines, and through programs). PersonRemovalService deletes a person's rows; a row for a step no
-- longer in the routine is never read, and goes at the program's next save.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'program_workout_targets')
BEGIN
    CREATE TABLE program_workout_targets (
        id                  BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        program_workout_id  BIGINT       NOT NULL,
        person_id           BIGINT       NOT NULL,
        routine_step_id     BIGINT       NOT NULL,
        position            INT          NOT NULL,
        set_count           INT          NULL,
        target_weight       DECIMAL(6,2) NULL,
        target_reps         INT          NULL,
        target_reps_max     INT          NULL,
        target_unit         NVARCHAR(2)  NULL,
        CONSTRAINT FK_program_workout_targets_workout FOREIGN KEY (program_workout_id)
            REFERENCES program_workouts(id) ON DELETE CASCADE,
        CONSTRAINT UX_program_workout_targets_place UNIQUE (program_workout_id, person_id, routine_step_id, position),
        CONSTRAINT CK_program_workout_targets_position CHECK (position >= 1),
        CONSTRAINT CK_program_workout_targets_unit
            CHECK ((target_weight IS NULL AND target_unit IS NULL)
                OR (target_weight IS NOT NULL AND target_unit IN ('lb', 'kg')))
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_program_workout_targets_person' AND object_id = OBJECT_ID('program_workout_targets'))
BEGIN
    CREATE INDEX IX_program_workout_targets_person ON program_workout_targets(person_id);
END
GO
