-- What a routine held for one person when they started it (Nate, Dec 26), for "did 5 of 6" and for programs
-- of several weeks later. A routine is edited in place, so this can't be worked out afterwards.
--
-- One row per VERSION, not per start: every start of an unchanged routine points at the same row
-- (routine_runs.plan_id, V187), and the first start after a change adds one. So it grows with how often
-- people change their routines, not with how often they work out. Never changed once written.
--
-- Per person, on a family routine too: which exercise somebody does at a step is theirs (V183), and the rows
-- go when that person does. routine_id is a SOFT reference, like routine_runs.routine_id and for its reason:
-- the history outlives the routine.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_run_plans')
BEGIN
    CREATE TABLE routine_run_plans (
        id          BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        person_id   BIGINT NOT NULL,
        routine_id  BIGINT NOT NULL,
        created_at  DATETIME2 NOT NULL,
        CONSTRAINT FK_routine_run_plans_person FOREIGN KEY (person_id)
            REFERENCES people(id) ON DELETE CASCADE
    );
END
GO

-- A start looks up the person's latest one for the routine (id, the clustered key, is in every index).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_routine_run_plans_person_routine' AND object_id = OBJECT_ID('routine_run_plans'))
BEGIN
    CREATE INDEX IX_routine_run_plans_person_routine ON routine_run_plans(person_id, routine_id);
END
GO
