-- Each person's own color (Duet loop 6; approved by Nate, Dec 22). It is their circle on the pill bar,
-- in the player and on Profile, and until now it came from their place in the household, so removing
-- someone shifted everybody after them.
--
-- Holds the color's NAME KEY ("violet"), never its hex, so a color can be retuned without touching
-- data. The keys are PersonColor's (backend) and personColors.js's (frontend).
--
-- NULL-able on purpose: while a deploy rolls, the old version still adds people without a color, and a
-- required column would refuse them. A person without one shows the color of their place, as before.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('people') AND name = 'color')
BEGIN
    ALTER TABLE people ADD color NVARCHAR(20) NULL;
END
GO

-- Everyone keeps the color they show today: the eight the app had, by place in the household, oldest
-- first (created_at, then id for a tie), cycling.
WITH placed AS (
    SELECT id, (ROW_NUMBER() OVER (PARTITION BY account_id ORDER BY created_at, id) - 1) % 8 AS slot
    FROM people
)
UPDATE p
SET p.color = CASE placed.slot
        WHEN 0 THEN N'terracotta'
        WHEN 1 THEN N'blue'
        WHEN 2 THEN N'violet'
        WHEN 3 THEN N'teal'
        WHEN 4 THEN N'berry'
        WHEN 5 THEN N'bronze'
        WHEN 6 THEN N'fern'
        ELSE N'slate'
    END
FROM people p
JOIN placed ON placed.id = p.id
WHERE p.color IS NULL;
GO
