-- Other exercises that can stand in for one step of a routine (Nate, Dec 26): Push-up "or Knee Push-up,
-- Incline Push-up", each with its own short note ("No bar needed"). Shared like the step itself: whoever
-- may change the routine writes them, everyone who has it sees them, and copies and links carry them.
--
-- The step's own exercise stays on routine_exercises and is never listed here. Which one a person does is
-- theirs, in routine_step_choices.
--
-- Cascades from the step, so taking out a step or a routine takes these too. The exercise does not cascade
-- (like routine_exercises.exercise_id): exercises are soft-deleted, and an account's routines go before its
-- exercises do.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_step_alternatives')
BEGIN
    CREATE TABLE routine_step_alternatives (
        id                   BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        routine_exercise_id  BIGINT NOT NULL,
        exercise_id          BIGINT NOT NULL,
        sort_order           INT NOT NULL,
        note                 NVARCHAR(200) NULL,
        CONSTRAINT FK_routine_step_alternatives_step FOREIGN KEY (routine_exercise_id)
            REFERENCES routine_exercises(id) ON DELETE CASCADE,
        CONSTRAINT FK_routine_step_alternatives_exercise FOREIGN KEY (exercise_id)
            REFERENCES exercises(id)
    );
END
GO

-- An exercise is offered once per step, and how a step's alternatives are read.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_routine_step_alternatives_step_exercise' AND object_id = OBJECT_ID('routine_step_alternatives'))
BEGIN
    CREATE UNIQUE INDEX UX_routine_step_alternatives_step_exercise
        ON routine_step_alternatives(routine_exercise_id, exercise_id);
END
GO
