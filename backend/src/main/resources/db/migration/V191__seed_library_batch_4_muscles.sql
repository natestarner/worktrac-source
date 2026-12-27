-- Muscles worked for the exercises V190 added, in V93's shape and by V93's rules, and seven corrections to
-- earlier ones (Front Lever said chest, not abs; the banded hip moves left out abductors).
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, prim NVARCHAR(200) NOT NULL, sec NVARCHAR(200) NOT NULL, fix BIT NOT NULL);
INSERT INTO @map (name, prim, sec, fix) VALUES
    (N'Seated Dumbbell Overhead Press',             N'shoulders', N'triceps,traps', 0),
    (N'Seated Overhead Dumbbell Tricep Extension',  N'triceps', N'', 0),
    (N'Seated Smith Machine Shoulder Press',        N'shoulders', N'triceps', 0),
    (N'Wide-Grip Pull-up',                          N'lats', N'upper_back,biceps,forearms', 0),
    (N'Leg Press Calf Raise',                       N'calves', N'', 0),
    (N'Incline Treadmill Walk',                     N'glutes,calves', N'quads,hamstrings', 0),
    (N'Dumbbell Bulgarian Split Squat',             N'quads,glutes', N'hamstrings,adductors', 0),
    (N'Dumbbell Walking Lunge',                     N'quads,glutes', N'hamstrings,adductors', 0),
    (N'Sled Pull',                                  N'upper_back,lats', N'biceps,hamstrings,glutes,cardio', 0),
    (N'Sandbag Lunge',                              N'quads,glutes', N'hamstrings,adductors,abs', 0),
    (N'Incline Machine Chest Press',                N'chest', N'shoulders,triceps', 0),
    (N'Standing Leg Curl',                          N'hamstrings', N'calves', 0),
    (N'Belt Squat',                                 N'quads,glutes', N'hamstrings,adductors', 0),
    (N'Machine High Row',                           N'lats,upper_back', N'biceps,rear_delts', 0),
    (N'Cable Hip Abduction',                        N'abductors,glutes', N'', 0),
    (N'Low-to-High Cable Fly',                      N'chest', N'shoulders', 0),
    (N'Banded Lateral Raise',                       N'shoulders', N'', 0),
    (N'Banded Chest Press',                         N'chest', N'triceps,shoulders', 0),
    (N'Banded Lat Pulldown',                        N'lats', N'biceps,upper_back', 0),
    (N'Banded Tricep Pushdown',                     N'triceps', N'', 0),
    (N'Banded Face Pull',                           N'rear_delts', N'upper_back,traps', 0),
    (N'Banded Leg Curl',                            N'hamstrings', N'', 0),
    (N'Glute-Ham Raise',                            N'hamstrings', N'glutes,calves', 0),
    (N'Curtsy Lunge',                               N'glutes,quads', N'adductors,hamstrings', 0),
    (N'Frog Pump',                                  N'glutes', N'adductors', 0),
    (N'Tibialis Raise',                             N'calves', N'', 0),
    (N'Burpee Broad Jump',                          N'full_body', N'quads,glutes,chest,cardio', 0),
    (N'Swim',                                       N'lats,shoulders', N'triceps,cardio', 0),
    (N'Hike',                                       N'quads,glutes', N'calves,hamstrings', 0),
    (N'Sprint',                                     N'hamstrings,quads', N'glutes,calves', 0),
    (N'Arm Circles',                                N'shoulders', N'', 0),
    (N'Wall Angel',                                 N'upper_back,shoulders', N'', 0),
    (N'Open Book',                                  N'upper_back', N'', 0),
    (N'Upper Back Foam Roll',                       N'upper_back', N'', 0),
    (N'Front Lever',                                N'lats,abs', N'', 1),
    (N'Banded Clamshell',                           N'glutes,abductors', N'', 1),
    (N'Banded Lateral Walk',                        N'glutes,abductors', N'', 1),
    (N'Banded Sumo Walk',                           N'glutes,abductors', N'', 1),
    (N'Clap Push-up',                               N'chest', N'triceps,shoulders', 1),
    (N'Plyo Push-up',                               N'chest,triceps', N'shoulders', 1),
    (N'Inchworm',                                   N'hamstrings', N'abs,shoulders', 1);

DELETE em FROM exercise_muscles em
JOIN exercises e ON e.id = em.exercise_id AND e.account_id IS NULL
JOIN @map m ON m.name = e.name AND m.fix = 1;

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
    THROW 50000, 'V191: muscles name an exercise that is not in the library', 1;
