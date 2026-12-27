-- The exercise a person does at a step instead of the routine's own (Nate, Dec 26), used every time until
-- they change it. No row: they do the routine's. Usually one of the step's alternatives, but any exercise is
-- allowed, and removing an alternative leaves it with whoever does it: nobody's exercise changes without
-- them, so exercise_id does not reference routine_step_alternatives.
--
-- person_id is a SOFT reference, like routine_step_targets.person_id and for its reason (V139): a second
-- cascade path from people is refused. PersonService.remove deletes the person's rows itself.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_step_choices')
BEGIN
    CREATE TABLE routine_step_choices (
        id                   BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        routine_exercise_id  BIGINT NOT NULL,
        person_id            BIGINT NOT NULL,
        exercise_id          BIGINT NOT NULL,
        CONSTRAINT FK_routine_step_choices_step FOREIGN KEY (routine_exercise_id)
            REFERENCES routine_exercises(id) ON DELETE CASCADE,
        CONSTRAINT FK_routine_step_choices_exercise FOREIGN KEY (exercise_id)
            REFERENCES exercises(id)
    );
END
GO

-- One per person per step, keyed on the person: the Routines list reads one person's in one statement.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_routine_step_choices_person_step' AND object_id = OBJECT_ID('routine_step_choices'))
BEGIN
    CREATE UNIQUE INDEX UX_routine_step_choices_person_step
        ON routine_step_choices(person_id, routine_exercise_id) INCLUDE (exercise_id);
END
GO
