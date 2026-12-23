-- Other names for the V159 exercises, by V117's rule: only names search would not already find.
--
-- Plus the plain word for five common lifts. Search lists the exercise whose WHOLE other name was typed
-- first (exerciseSearch.js), so "row" leads with Barbell Row and its variations follow, as "squat",
-- "bench" and "deadlift" already do from V96.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, aliases NVARCHAR(1000) NOT NULL);
INSERT INTO @map (name, aliases) VALUES
    (N'Machine Calf Extension',          N'Calf Press|Seated Calf Press|Horizontal Calf Press|Toe Press|Leg Press Calf Raise|Seated Calf Extension'),
    (N'Single-Leg Press',                N'Single-Leg Leg Press|One-Leg Press'),
    (N'Horizontal Leg Press',            N'Seated Leg Press|Leg Press Machine'),
    (N'Single-Leg Lying Leg Curl',       N'One-Leg Hamstring Curl'),
    (N'Machine Glute Bridge',            N'Machine Hip Thrust|Hip Thrust Machine|Glute Drive'),
    (N'Seated Dip Machine',              N'Machine Tricep Dip|Tricep Press Machine'),
    (N'Machine Back Extension',          N'Lower Back Machine'),
    (N'Machine Crunch',                  N'Ab Machine|Seated Ab Crunch Machine'),
    (N'Captain''s Chair Knee Raise',     N'Captains Chair Knee Raise|Vertical Knee Raise'),
    (N'Captain''s Chair Leg Raise',      N'Captains Chair Leg Raise|Vertical Leg Raise'),
    (N'Single-Arm Lat Pulldown',         N'One-Arm Lat Pulldown'),
    (N'Cable Hammer Curl',               N'Rope Hammer Curl'),
    (N'Cable Glute Kickback',            N'Cable Hip Extension'),
    (N'Smith Machine Romanian Deadlift', N'Smith Machine RDL'),
    (N'Rack Pull',                       N'Partial Deadlift'),
    (N'Paused Squat',                    N'Paused Back Squat'),
    (N'Push Jerk',                       N'Barbell Push Jerk|Power Jerk'),
    (N'Reverse-Grip Barbell Curl',       N'Barbell Reverse Curl'),
    (N'Dumbbell Sumo Squat',             N'Dumbbell Plie Squat'),
    (N'Dumbbell Skull Crusher',          N'Lying Dumbbell Tricep Extension'),
    -- the plain word, on the common version
    (N'Barbell Row',         N'Row'),
    (N'Dumbbell Bicep Curl', N'Curl'),
    (N'Forward Lunge',       N'Lunge'),
    (N'Chest Dip',           N'Dip'),
    (N'Dumbbell Chest Fly',  N'Fly');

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
    THROW 50000, 'V161: an alias names an exercise that is not in the library', 1;
