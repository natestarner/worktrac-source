-- History reads a person's runs from this index alone (HistoryMonths' 'R' rows, V225), so the program columns it
-- now reads (V235) are carried in it too. The key and the other columns stay; DROP_EXISTING swaps it in place.
IF NOT EXISTS (
    SELECT 1
    FROM sys.index_columns ic
    JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id
    JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
    WHERE i.object_id = OBJECT_ID('routine_runs')
      AND i.name = 'IX_routine_runs_person_id_routine_id'
      AND c.name = 'program_id'
)
BEGIN
    CREATE INDEX IX_routine_runs_person_id_routine_id
        ON routine_runs(person_id, routine_id)
        INCLUDE (started_at, ended_at, routine_name, group_key, program_id, program_name, program_week)
        WITH (DROP_EXISTING = ON);
END
GO
