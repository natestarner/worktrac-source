-- On a copy made with Add (V153), which step of the source routine each step came from, so loop 3
-- can say what changed step by step. No foreign key, like routines.source_routine_id: the source is
-- usually another household's and may be deleted or edited away. Null on every other step.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'source_step_id')
BEGIN
    ALTER TABLE routine_exercises ADD source_step_id BIGINT NULL;
END
GO
