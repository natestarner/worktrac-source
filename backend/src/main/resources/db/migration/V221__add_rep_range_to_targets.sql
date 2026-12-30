-- The top of a rep range (Dec 2026): "6 to 8 reps". target_reps stays the bottom, which is what every build so
-- far reads and writes, so an older app shows and aims for 6. NULL is one number, as every target is today.
--
-- One column, wherever a target's reps are kept: a person's own (V139), their later sets (V176), what they
-- aimed for on the day (V181), and the reps a family routine shows somebody with none of their own (V175).
--
-- No CHECK against target_reps: a 2.5 server writes target_reps alone, and must not fail on a row that has a
-- range. The service keeps the top above the bottom.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_step_targets') AND name = 'target_reps_max')
BEGIN
    ALTER TABLE routine_step_targets ADD target_reps_max INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_step_target_sets') AND name = 'target_reps_max')
BEGIN
    ALTER TABLE routine_step_target_sets ADD target_reps_max INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_run_targets') AND name = 'target_reps_max')
BEGIN
    ALTER TABLE routine_run_targets ADD target_reps_max INT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'target_reps_max')
BEGIN
    ALTER TABLE routine_exercises ADD target_reps_max INT NULL;
END
GO
