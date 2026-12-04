-- Other names for the V128 exercises, in V96's shape ('|'-separated), and the names of the five
-- candidates left out as near-twins, added to the exercise they duplicate.
--
-- Only where search would NOT already find the exercise from it: search matches every typed word
-- inside the name, so "Downward Dog" finds Downward-Facing Dog without help, while "Running" (Run),
-- "Childs Pose" or "Clap Push-Ups" need one. Same hygiene as V96/V117: no alias is another library
-- exercise's name or sits on two exercises (LibraryExerciseAliasesTest), and this throws on a name that
-- matches nothing.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, aliases NVARCHAR(1000) NOT NULL);
INSERT INTO @map (name, aliases) VALUES
    (N'Air Bike',                           N'Assault Bike|Fan Bike'),
    (N'Battle Rope Double Slam',            N'Battle Rope Slams'),
    (N'Bike Ride',                          N'Cycling|Biking'),
    (N'Elliptical',                         N'Elliptical Trainer|Cross Trainer'),
    (N'Rowing Machine',                     N'Rower|Indoor Rowing'),
    (N'Run',                                N'Running|Jogging'),
    (N'Stair Climber',                      N'StairMaster|Stair Stepper'),
    (N'Stationary Bike',                    N'Exercise Bike|Spin Bike'),
    (N'Treadmill Run',                      N'Treadmill Running'),
    (N'Treadmill Walk',                     N'Incline Treadmill Walk|Treadmill Walking'),
    (N'Walk',                               N'Walking'),
    (N'Scissor Kick',                       N'Scissor Kicks'),
    (N'Six Inch Hold',                      N'6 Inch Hold'),
    (N'Supported Shoulderstand',            N'Shoulder Stand'),
    (N'Clap Push-up',                       N'Clap Push-Ups'),
    (N'Plyo Push-up',                       N'Plyometric Push-up|Plyo Push-Ups'),
    (N'Child''s Pose',                      N'Childs Pose'),
    (N'Front-to-Back Leg Swing',            N'Leg Swings'),
    (N'Lateral Leg Swing',                  N'Side-to-Side Leg Swing'),
    (N'Garland Pose',                       N'Yogi Squat'),
    (N'Pigeon Stretch',                     N'Pigeon Pose'),
    (N'World''s Greatest Stretch',          N'Worlds Greatest Stretch'),
    (N'Inchworm',                           N'Inch Worm'),
    (N'Squat Hold',                         N'Deep Squat Hold'),
    (N'Farmer''s Carry',                    N'Kettlebell Farmer''s Walk'),
    (N'Overhead Carry',                     N'Kettlebell Overhead Carry'),
    (N'Superman Hold',                      N'Locust Pose'),
    (N'Dead Hang',                          N'Ring Dead Hang');

INSERT INTO exercise_aliases (exercise_id, alias)
SELECT e.id, LTRIM(RTRIM(s.value))
FROM @map AS m
JOIN exercises AS e ON e.name = m.name AND e.account_id IS NULL
CROSS APPLY STRING_SPLIT(m.aliases, '|') AS s
WHERE LTRIM(RTRIM(s.value)) <> ''
  AND NOT EXISTS (
      SELECT 1 FROM exercise_aliases a
      WHERE a.exercise_id = e.id AND a.alias = LTRIM(RTRIM(s.value))
  );

IF EXISTS (
    SELECT 1 FROM @map m
    WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = m.name AND e.account_id IS NULL)
)
    THROW 50000, 'V130: an alias names an exercise that is not in the library', 1;
