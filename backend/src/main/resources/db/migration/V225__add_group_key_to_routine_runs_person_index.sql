-- History now sends who a routine was started with (HistoryRunDto.groupKey, for the Family page), and it reads
-- a person's runs from this index (HistoryMonths' 'R' rows). Without group_key in it, every run read costs a
-- second lookup into the table on every History sync. The index keeps its key and the columns it had;
-- DROP_EXISTING swaps it in place, so it is never missing. No table, column or row changes.
--
-- Approved by Nate, 2026-12-27 ("Yes, add it to the index"). 225 is a working number: it takes the next one
-- free when this lands on main (release notes: docs/architecture/family-page.md).
IF NOT EXISTS (
    SELECT 1
    FROM sys.index_columns ic
    JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
    JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
    WHERE i.object_id = OBJECT_ID('routine_runs')
      AND i.name = 'IX_routine_runs_person_id_routine_id'
      AND c.name = 'group_key'
)
BEGIN
    CREATE INDEX IX_routine_runs_person_id_routine_id
        ON routine_runs(person_id, routine_id)
        INCLUDE (started_at, ended_at, routine_name, group_key)
        WITH (DROP_EXISTING = ON);
END
GO
