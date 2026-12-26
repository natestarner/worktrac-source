-- The steps of a routine_run_plans row, in the order they play, `position` from 1.
--
--   exercise_id         the step's own exercise
--   chosen_exercise_id  the one this person does there instead (V183); null: the step's own
--   rounds              how many times the step plays: the routine's rounds, or 1 in a warm-up or cool-down
--   planned_seconds     a timed routine's countdown; null when the step has none
--
-- Weights, reps and sets aimed for are not here: they change far more often, and routine_run_targets (V181)
-- keeps them for each start. routine_step_id and the exercises are SOFT references, because history outlives
-- both. No id of its own: the plan and the position are the row, so a step costs one small index entry.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_run_plan_steps')
BEGIN
    CREATE TABLE routine_run_plan_steps (
        plan_id             BIGINT NOT NULL,
        position            INT NOT NULL,
        routine_step_id     BIGINT NOT NULL,
        exercise_id         BIGINT NOT NULL,
        chosen_exercise_id  BIGINT NULL,
        rounds              INT NOT NULL,
        planned_seconds     INT NULL,
        CONSTRAINT PK_routine_run_plan_steps PRIMARY KEY (plan_id, position),
        CONSTRAINT FK_routine_run_plan_steps_plan FOREIGN KEY (plan_id)
            REFERENCES routine_run_plans(id) ON DELETE CASCADE
    );
END
GO
