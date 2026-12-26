-- The library's two machines that lift part of the person (load_type 'assisted', V188). A band has no
-- number, so Band-Assisted Pull-up stays 'bodyweight'.
--
-- This moves their row_version, which is in History's fingerprint, so every device fetches the months it
-- did them in again and gets each set marked. No logged set changes.
DECLARE @assisted TABLE (name NVARCHAR(200) NOT NULL PRIMARY KEY);
INSERT INTO @assisted (name) VALUES
    (N'Assisted Dip Machine'),
    (N'Assisted Pull-up Machine');

IF EXISTS (
    SELECT 1 FROM @assisted a
    WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = a.name AND e.account_id IS NULL)
)
    THROW 50000, 'V189: an assisted machine is not in the library', 1;

UPDATE e
SET load_type = 'assisted'
FROM exercises AS e
JOIN @assisted AS a ON a.name = e.name
WHERE e.account_id IS NULL;
