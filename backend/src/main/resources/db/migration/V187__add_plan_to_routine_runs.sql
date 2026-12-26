-- Which version of the routine a run was started from (V185). Null: a run from before this, or of a routine
-- that was already gone when the run reached the server. Nothing fills those in: a guess from today's
-- routine would be wrong for anyone who has changed it.
--
-- NO ACTION, because a person's runs and plans both cascade from people already and SQL Server refuses a
-- second path (workout_sets.routine_run_id is the same).
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE name = 'plan_id' AND object_id = OBJECT_ID('routine_runs'))
BEGIN
    ALTER TABLE routine_runs ADD plan_id BIGINT NULL
        CONSTRAINT FK_routine_runs_plan FOREIGN KEY REFERENCES routine_run_plans(id);
END
GO

-- The foreign key is checked from the plan's side when a person is deleted, which would otherwise read every
-- run there is, once per plan.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_routine_runs_plan_id' AND object_id = OBJECT_ID('routine_runs'))
BEGIN
    CREATE INDEX IX_routine_runs_plan_id ON routine_runs(plan_id) WHERE plan_id IS NOT NULL;
END
GO
