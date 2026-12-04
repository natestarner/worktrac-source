-- Whether an exercise's sets count toward the muscles it works on Trends' muscle map
-- (utils/muscleSets.js). 1, the default, for every exercise that exists, so nothing anybody sees
-- changes. 0 for stretches and cardio (V128 onwards): a hamstring stretch keeps hamstrings as its
-- muscle, for search, filters and its drawing, but stretching it is not hamstring work, so its sets
-- count as conditioning instead, like Full body and Cardio. Decided with Nate, 2026-12-04.
--
-- A column rather than another muscle label, because the muscles stay true either way and this is a
-- second question about the exercise. Changing it later, for one exercise or all of them, is a data
-- change with no code. Household exercises take the default and nothing writes it yet.
--
-- Adding a NOT NULL column with a constant default is metadata-only, so no exercise's row_version
-- moves and no device re-downloads History for it (backend-core.md, History sync). The two UPDATEs
-- below do move theirs, once, for the months that name them: cheap, and History carries no new field.
--
-- ⚠️ THE GO IS LOAD-BEARING: the UPDATE names the new column, and SQL Server compiles a whole batch
-- before running any of it.
IF NOT EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID('exercises') AND name = 'counts_toward_muscles'
)
BEGIN
    ALTER TABLE exercises
        ADD counts_toward_muscles BIT NOT NULL
            CONSTRAINT DF_exercises_counts_toward_muscles DEFAULT 1 WITH VALUES;
END
GO

-- The library's existing cardio, so old and new cardio count the same way. Both were already
-- described mainly as Cardio (V93), so only their helpers (calves; shoulders, forearms, abs) stop
-- counting as half sets.
UPDATE exercises
SET counts_toward_muscles = 0
WHERE account_id IS NULL
  AND name IN (N'Jump Rope', N'Battle Ropes');

IF (SELECT COUNT(*) FROM exercises
    WHERE account_id IS NULL AND name IN (N'Jump Rope', N'Battle Ropes')) <> 2
    THROW 50000, 'V127: Jump Rope or Battle Ropes is not in the library', 1;
