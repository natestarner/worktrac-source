-- Who did a family routine together (phase 2b, "Who's doing this?").
--
-- Starting a family routine for several people gives each of them their OWN run (a run, like a
-- set, stays with its person: their "Nth time", their report and their History are theirs, and
-- removing one person never touches another's). The device mints one group key at that Start and
-- every picked person's run carries it, so the runs started together are the one record of who took
-- part. Null for a run started by one person with no picker (every run before this, and every
-- routine that isn't Family).
--
-- Not unique: it is shared by the runs of one group. No foreign key: there is no group table, the key
-- is the group. Every read of it is scoped to one account (RoutineRunRepository).
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_runs') AND name = 'group_key')
BEGIN
    ALTER TABLE routine_runs ADD group_key NVARCHAR(64) NULL;
END
GO

-- Finding the other runs of a group: the report's "Who" and the next Start's preselection.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_routine_runs_group_key' AND object_id = OBJECT_ID('routine_runs'))
BEGIN
    CREATE INDEX IX_routine_runs_group_key
        ON routine_runs(group_key)
        INCLUDE (person_id)
        WHERE group_key IS NOT NULL;
END
GO
