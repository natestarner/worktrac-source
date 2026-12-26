-- Which exercises take a distance beside their time, and how their pace is said. NULL (every other
-- exercise, and a household's own) means no distance is asked for. The style is only how it is shown:
-- a distance and its records are worked out the same way for all three.
--
--   'pace'   time per mile or kilometer (9:12 /mi)
--   'speed'  miles or kilometers an hour (15.4 mph), what a bike's own display says
--   'split'  time per 500 meters, with the distance in meters (2:05 /500m), what a rower's says
--
-- tracking_type stays 'duration': an installed app reads any value it doesn't know as weight and reps.
--
-- ⚠️ THE GO IS LOAD-BEARING: the UPDATE names the new column, and SQL Server compiles a whole batch
-- before running any of it.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('exercises') AND name = 'distance_style')
BEGIN
    ALTER TABLE exercises ADD distance_style NVARCHAR(20) NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_exercises_distance_style')
BEGIN
    ALTER TABLE exercises ADD CONSTRAINT CK_exercises_distance_style
        CHECK (distance_style IS NULL OR distance_style IN (N'pace', N'speed', N'split'));
END
GO

DECLARE @styles TABLE (name NVARCHAR(200) NOT NULL PRIMARY KEY, style NVARCHAR(20) NOT NULL);
INSERT INTO @styles (name, style) VALUES
    (N'Run', N'pace'),
    (N'Walk', N'pace'),
    (N'Treadmill Run', N'pace'),
    (N'Treadmill Walk', N'pace'),
    (N'Bike Ride', N'speed'),
    (N'Stationary Bike', N'speed'),
    (N'Air Bike', N'speed'),
    (N'Elliptical', N'speed'),
    (N'Rowing Machine', N'split'),
    (N'SkiErg', N'split');

IF EXISTS (
    SELECT 1 FROM @styles s
    WHERE NOT EXISTS (
        SELECT 1 FROM exercises e
        WHERE e.name = s.name AND e.account_id IS NULL AND e.tracking_type = 'duration'
    )
)
    THROW 50000, 'V177: a distance exercise is not a timed exercise in the library', 1;

UPDATE e
SET distance_style = s.style
FROM exercises AS e
JOIN @styles AS s ON s.name = e.name
WHERE e.account_id IS NULL;
