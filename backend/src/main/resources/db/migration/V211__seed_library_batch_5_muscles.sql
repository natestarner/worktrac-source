-- Muscles worked for the exercises V210 added, in V93's shape and by V93's rules.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, prim NVARCHAR(200) NOT NULL, sec NVARCHAR(200) NOT NULL);
INSERT INTO @map (name, prim, sec) VALUES
    (N'Lateral Shuffle',            N'cardio', N'quads,glutes,abductors'),
    (N'Fast Feet',                  N'cardio', N'quads,calves'),
    (N'Heisman',                    N'cardio', N'quads,glutes,obliques'),
    (N'Line Hops',                  N'cardio', N'calves,quads'),
    (N'Pogo Jump',                  N'calves', N'quads,cardio'),
    (N'Single-Leg Hop',             N'calves,quads', N'glutes,cardio'),
    (N'Step Jack',                  N'cardio', N'shoulders,abductors'),
    (N'Squat Jack',                 N'quads,glutes', N'adductors,calves,cardio'),
    (N'Pop Squat',                  N'quads,glutes', N'adductors,calves,cardio'),
    (N'Marching in Place',          N'cardio', N'hip_flexors,quads'),
    (N'Front Kick',                 N'hip_flexors,quads', N'abs,glutes,cardio'),
    (N'Standing Punches',           N'cardio', N'shoulders,abs'),
    (N'Standing Crunch',            N'abs', N'obliques,hip_flexors'),
    (N'Plank Up-Down',              N'abs', N'shoulders,triceps,chest'),
    (N'Plank Hip Dip',              N'obliques', N'abs,shoulders'),
    (N'Plank to Pike',              N'abs', N'shoulders,hamstrings'),
    (N'Plank Drag',                 N'abs', N'obliques,shoulders,lats'),
    (N'Push-up to Side Plank',      N'chest,obliques', N'triceps,shoulders,abs'),
    (N'Side Plank Dip',             N'obliques', N'abs,abductors'),
    (N'Side Plank Reach-Through',   N'obliques', N'abs,shoulders'),
    (N'Superman Swimmer',           N'lower_back', N'glutes,upper_back'),
    (N'Toe Touch Crunch',           N'abs', N''),
    (N'Straight-Arm Sit-up',        N'abs', N'hip_flexors'),
    (N'Tuck to Extend',             N'abs', N'hip_flexors'),
    (N'Alternating Leg Lower',      N'abs', N'hip_flexors'),
    (N'Lying Hip Raise',            N'abs', N'hip_flexors'),
    (N'Lying Leg Circles',          N'abs', N'hip_flexors,adductors'),
    (N'Dumbbell March',             N'abs,hip_flexors', N'obliques,forearms'),
    (N'Dumbbell Clean',             N'glutes,hamstrings,traps', N'quads,shoulders,forearms'),
    (N'Dumbbell Burpee',            N'full_body', N'chest,quads,glutes,cardio'),
    (N'Dumbbell Woodchop',          N'obliques', N'abs,shoulders'),
    (N'Around the World',           N'shoulders', N'chest,traps'),
    (N'B-Stance Squat',             N'quads,glutes', N'hamstrings,adductors'),
    (N'Glute Bridge Chest Press',   N'chest,glutes', N'triceps,shoulders,hamstrings'),
    (N'Reverse-Grip Chest Press',   N'chest', N'triceps,shoulders'),
    (N'Reverse-Grip Dumbbell Row',  N'lats,upper_back', N'biceps,rear_delts'),
    (N'Wide Dumbbell Row',          N'rear_delts,upper_back', N'biceps,traps'),
    (N'Seesaw Row',                 N'lats,upper_back', N'biceps,rear_delts,abs');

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
    THROW 50000, 'V211: muscles name an exercise that is not in the library', 1;
