-- Muscles worked for the 34 exercises V159 added, in V93's shape and by V93's rules: primary is what
-- the movement is FOR, secondary the real helpers only, matched to each one's closest relative.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, prim NVARCHAR(200) NOT NULL, sec NVARCHAR(200) NOT NULL);
INSERT INTO @map (name, prim, sec) VALUES
    (N'Machine Calf Extension',          N'calves', N''),
    (N'Donkey Calf Raise Machine',       N'calves', N''),
    (N'Single-Leg Press',                N'quads,glutes', N'hamstrings'),
    (N'Horizontal Leg Press',            N'quads,glutes', N'hamstrings'),
    (N'Single-Leg Lying Leg Curl',       N'hamstrings', N'calves'),
    (N'Machine Glute Bridge',            N'glutes', N'hamstrings'),
    (N'Seated Dip Machine',              N'triceps', N'chest,shoulders'),
    (N'Machine Back Extension',          N'lower_back', N'glutes'),
    (N'Machine Crunch',                  N'abs', N''),
    (N'Captain''s Chair Knee Raise',     N'abs', N'hip_flexors,obliques'),
    (N'Captain''s Chair Leg Raise',      N'abs', N'hip_flexors,obliques'),
    (N'Single-Arm Lat Pulldown',         N'lats', N'biceps,upper_back'),
    (N'Cable Hammer Curl',               N'biceps', N'forearms'),
    (N'Cable Glute Kickback',            N'glutes', N'hamstrings'),
    (N'Smith Machine Hip Thrust',        N'glutes', N'hamstrings'),
    (N'Smith Machine Romanian Deadlift', N'hamstrings,glutes', N'lower_back'),
    (N'Smith Machine Reverse Lunge',     N'quads,glutes', N'hamstrings,adductors'),
    (N'Smith Machine Good Morning',      N'hamstrings,lower_back', N'glutes'),
    (N'Rack Pull',                       N'lower_back,glutes', N'hamstrings,traps,upper_back,forearms'),
    (N'Paused Squat',                    N'quads,glutes', N'hamstrings,adductors,lower_back'),
    (N'Paused Deadlift',                 N'hamstrings,glutes,lower_back', N'quads,upper_back,traps,forearms'),
    (N'Landmine Press',                  N'shoulders', N'triceps,chest'),
    (N'Hang Power Clean',                N'glutes,hamstrings,traps', N'quads,shoulders,upper_back,lower_back'),
    (N'Hang Snatch',                     N'glutes,hamstrings,shoulders', N'traps,quads,upper_back,lower_back'),
    (N'Push Jerk',                       N'shoulders,quads', N'triceps,traps,glutes'),
    (N'Reverse-Grip Barbell Curl',       N'forearms,biceps', N''),
    (N'Dumbbell Calf Raise',             N'calves', N''),
    (N'Dumbbell Hip Thrust',             N'glutes', N'hamstrings'),
    (N'Dumbbell Sumo Squat',             N'quads,glutes,adductors', N'hamstrings'),
    (N'Dumbbell Front Squat',            N'quads,glutes', N'adductors,abs'),
    (N'Dumbbell Snatch',                 N'glutes,hamstrings,shoulders', N'quads,traps,lower_back'),
    (N'Dumbbell Push Press',             N'shoulders', N'triceps,traps,quads,glutes'),
    (N'Dumbbell Clean and Press',        N'shoulders,glutes,hamstrings', N'quads,triceps,traps,lower_back'),
    (N'Dumbbell Skull Crusher',          N'triceps', N'');

INSERT INTO exercise_muscles (exercise_id, muscle_code, role)
SELECT e.id, LTRIM(RTRIM(s.value)), r.role
FROM @map AS m
JOIN exercises AS e ON e.name = m.name AND e.account_id IS NULL
CROSS APPLY (VALUES ('primary', m.prim), ('secondary', m.sec)) AS r(role, list)
CROSS APPLY STRING_SPLIT(r.list, ',') AS s
WHERE LTRIM(RTRIM(s.value)) <> ''
  AND NOT EXISTS (
      SELECT 1 FROM exercise_muscles em
      WHERE em.exercise_id = e.id AND em.muscle_code = LTRIM(RTRIM(s.value))
  );

IF EXISTS (
    SELECT 1 FROM @map m
    WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = m.name AND e.account_id IS NULL)
)
    THROW 50000, 'V160: muscles name an exercise that is not in the library', 1;
