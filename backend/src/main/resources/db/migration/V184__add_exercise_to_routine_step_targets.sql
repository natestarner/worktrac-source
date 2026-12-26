-- A target remembers which exercise it is for (Nate, Dec 26): 15 push-ups and 8 knee push-ups are two
-- targets of one person at one step. NULL is the step's own exercise, which is every target written before
-- this and all an older build reads or writes.
--
-- One row per person, step and exercise from here on. SQL Server counts NULLs as equal in a unique index, so
-- there is still only one row for the step's own exercise.
IF NOT EXISTS (SELECT 1 FROM sys.columns
               WHERE name = 'exercise_id' AND object_id = OBJECT_ID('routine_step_targets'))
BEGIN
    ALTER TABLE routine_step_targets ADD exercise_id BIGINT NULL
        CONSTRAINT FK_routine_step_targets_exercise FOREIGN KEY REFERENCES exercises(id);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_routine_step_targets_step_person_exercise' AND object_id = OBJECT_ID('routine_step_targets'))
BEGIN
    CREATE UNIQUE INDEX UX_routine_step_targets_step_person_exercise
        ON routine_step_targets(routine_exercise_id, person_id, exercise_id);
END
GO

-- After the new one exists, so the table is never without its rule.
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_routine_step_targets_step_person' AND object_id = OBJECT_ID('routine_step_targets'))
BEGIN
    DROP INDEX UX_routine_step_targets_step_person ON routine_step_targets;
END
GO
