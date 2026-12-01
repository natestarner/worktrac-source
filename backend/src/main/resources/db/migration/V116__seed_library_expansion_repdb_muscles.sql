-- Muscles worked for the 103 exercises V115 added, in V93's shape (primary CSV, secondary CSV) and by
-- V93's rules: primary is what the movement is FOR, secondary the real helpers only. Muscle &
-- Strength's exercise profile (target and secondary muscles, read 2026-11-30) was the starting point,
-- trimmed to Huddle's style where it lists every muscle that is merely awake (their Clean and Jerk
-- names thirteen), and matched to how V93 describes each one's closest relative.
-- Throws if a name matches no library exercise (LibraryExerciseMusclesTest would also notice).
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, prim NVARCHAR(200) NOT NULL, sec NVARCHAR(200) NOT NULL);
INSERT INTO @map (name, prim, sec) VALUES
    (N'Archer Pull-up',                          N'lats',                              N'biceps,upper_back,forearms'),
    (N'Behind-the-Neck Lat Pulldown',            N'lats',                              N'biceps,upper_back,rear_delts'),
    (N'Close-Grip Pull-up',                      N'lats',                              N'biceps,upper_back,forearms'),
    (N'Reverse-Grip Barbell Row',                N'upper_back,lats',                   N'biceps,rear_delts,lower_back'),
    (N'Reverse-Grip Lat Pulldown',               N'lats',                              N'biceps,upper_back'),
    (N'Reverse-Grip Smith Machine Row',          N'upper_back,lats',                   N'biceps,rear_delts,lower_back'),
    (N'Rope Climb',                              N'lats',                              N'biceps,forearms,upper_back'),
    (N'Smith Machine Row',                       N'upper_back,lats',                   N'biceps,rear_delts,lower_back'),
    (N'V-Bar Lat Pulldown',                      N'lats',                              N'biceps,upper_back'),
    (N'Barbell Drag Curl',                       N'biceps',                            N'forearms'),
    (N'Barbell Preacher Curl',                   N'biceps',                            N''),
    (N'Barbell Wrist Curl',                      N'forearms',                          N''),
    (N'Cable Wrist Curl',                        N'forearms',                          N''),
    (N'Close-Grip Barbell Curl',                 N'biceps',                            N'forearms'),
    (N'Dumbbell Preacher Curl',                  N'biceps',                            N''),
    (N'Dumbbell Reverse Wrist Curl',             N'forearms',                          N''),
    (N'Plate Pinch',                             N'forearms',                          N''),
    (N'Preacher Hammer Curl',                    N'biceps',                            N'forearms'),
    (N'Single-Arm Hammer Curl',                  N'biceps',                            N'forearms'),
    (N'Wrist Roller',                            N'forearms',                          N''),
    (N'Barbell Pullover',                        N'chest,lats',                        N'triceps'),
    (N'Dumbbell Pullover',                       N'chest,lats',                        N'triceps'),
    (N'Incline Smith Machine Bench Press',       N'chest',                             N'shoulders,triceps'),
    (N'Kettlebell Floor Press',                  N'chest,triceps',                     N'shoulders'),
    (N'Paused Barbell Bench Press',              N'chest',                             N'triceps,shoulders'),
    (N'Single-Arm Kettlebell Floor Press',       N'chest,triceps',                     N'shoulders,obliques'),
    (N'Straight Bar Dip',                        N'chest',                             N'triceps,shoulders'),
    (N'Wide-Grip Barbell Bench Press',           N'chest',                             N'shoulders,triceps'),
    (N'Dragon Flag',                             N'abs',                               N'hip_flexors,obliques'),
    (N'Dumbbell Side Bend',                      N'obliques',                          N'lower_back'),
    (N'Exercise Ball Knee Tuck',                 N'abs',                               N'hip_flexors,shoulders'),
    (N'Kettlebell Windmill',                     N'obliques',                          N'shoulders,abs,hamstrings'),
    (N'Pallof Press',                            N'abs,obliques',                      N''),
    (N'Superman',                                N'lower_back',                        N'glutes,upper_back'),
    (N'Barbell Clean and Jerk',                  N'glutes,hamstrings,quads,shoulders', N'traps,triceps,upper_back,lower_back'),
    (N'Barbell Muscle Snatch',                   N'shoulders,traps',                   N'glutes,hamstrings,upper_back,lower_back'),
    (N'Barbell Split Jerk',                      N'shoulders,quads',                   N'triceps,traps,glutes'),
    (N'Double Kettlebell Clean',                 N'glutes,hamstrings',                 N'quads,traps,forearms,lower_back'),
    (N'Double Kettlebell Clean and Press',       N'shoulders,glutes,hamstrings',       N'quads,triceps,traps,lower_back'),
    (N'Double Kettlebell Jerk',                  N'shoulders,quads',                   N'triceps,traps,glutes'),
    (N'Double Kettlebell Snatch',                N'glutes,hamstrings,shoulders',       N'traps,upper_back,lower_back'),
    (N'Kettlebell Sumo Deadlift High Pull',      N'glutes,hamstrings,traps',           N'shoulders,quads,upper_back'),
    (N'Single-Arm Kettlebell Swing',             N'glutes,hamstrings',                 N'lower_back,shoulders,obliques,forearms'),
    (N'Back Extension',                          N'lower_back,glutes',                 N'hamstrings'),
    (N'Banded Glute Bridge',                     N'glutes',                            N'hamstrings,abductors'),
    (N'Banded Good Morning',                     N'hamstrings,lower_back',             N'glutes'),
    (N'Barbell Glute Bridge',                    N'glutes',                            N'hamstrings'),
    (N'Deficit Deadlift',                        N'hamstrings,glutes,lower_back',      N'quads,upper_back,traps,forearms'),
    (N'Dumbbell Deadlift',                       N'hamstrings,glutes,lower_back',      N'quads,traps,forearms'),
    (N'Glute Kickback',                          N'glutes',                            N'hamstrings'),
    (N'Kettlebell Single-Leg Deadlift',          N'hamstrings,glutes',                 N'lower_back,abs'),
    (N'Kettlebell Sumo Deadlift',                N'glutes,hamstrings',                 N'quads,adductors,lower_back'),
    (N'Nordic Hamstring Curl',                   N'hamstrings',                        N'glutes,calves'),
    (N'Single-Leg Glute Bridge',                 N'glutes',                            N'hamstrings'),
    (N'Single-Leg Hip Thrust',                   N'glutes',                            N'hamstrings'),
    (N'Single-Leg Romanian Deadlift',            N'hamstrings,glutes',                 N'lower_back'),
    (N'Barbell Bulgarian Split Squat',           N'quads,glutes',                      N'hamstrings,adductors'),
    (N'Barbell Calf Raise',                      N'calves',                            N''),
    (N'Barbell Reverse Lunge',                   N'quads,glutes',                      N'hamstrings,adductors'),
    (N'Barbell Sumo Squat',                      N'quads,glutes,adductors',            N'hamstrings,lower_back'),
    (N'Bodyweight Calf Raise',                   N'calves',                            N''),
    (N'Donkey Calf Raise',                       N'calves',                            N''),
    (N'Dumbbell Split Squat',                    N'quads,glutes',                      N'hamstrings,adductors'),
    (N'Exercise Ball Wall Squat',                N'quads,glutes',                      N'hamstrings'),
    (N'Forward Lunge',                           N'quads,glutes',                      N'hamstrings,adductors'),
    (N'Hack Squat Calf Raise',                   N'calves',                            N''),
    (N'Kettlebell Goblet Squat',                 N'quads,glutes',                      N'adductors,abs'),
    (N'Kettlebell Reverse Lunge',                N'quads,glutes',                      N'hamstrings,adductors'),
    (N'Pistol Squat',                            N'quads,glutes',                      N'hamstrings,adductors,abs'),
    (N'Reverse Lunge',                           N'quads,glutes',                      N'hamstrings,adductors'),
    (N'Single-Arm Kettlebell Front Squat',       N'quads,glutes',                      N'obliques,abs'),
    (N'Sissy Squat',                             N'quads',                             N''),
    (N'Smith Machine Bulgarian Split Squat',     N'quads,glutes',                      N'hamstrings,adductors'),
    (N'Smith Machine Front Squat',               N'quads',                             N'glutes,abs'),
    (N'Split Squat',                             N'quads,glutes',                      N'hamstrings,adductors'),
    (N'Step-Up',                                 N'quads,glutes',                      N'hamstrings'),
    (N'Zercher Squat',                           N'quads,glutes',                      N'abs,upper_back,biceps'),
    (N'Close-Grip Push-up',                      N'triceps',                           N'chest,shoulders'),
    (N'Decline Push-up',                         N'chest',                             N'triceps,shoulders,abs'),
    (N'Exercise Ball Push-up',                   N'chest',                             N'triceps,shoulders,abs'),
    (N'Knee Push-up',                            N'chest',                             N'triceps,shoulders'),
    (N'Ring Push-up',                            N'chest',                             N'triceps,shoulders,abs'),
    (N'Spiderman Push-up',                       N'chest',                             N'triceps,shoulders,obliques'),
    (N'Wall Push-up',                            N'chest',                             N'triceps,shoulders'),
    (N'Band Pull-Apart',                         N'rear_delts',                        N'upper_back,traps'),
    (N'Banded Overhead Press',                   N'shoulders',                         N'triceps,traps'),
    (N'Barbell Front Raise',                     N'shoulders',                         N'chest'),
    (N'Behind-the-Back Barbell Shrug',           N'traps',                             N'forearms'),
    (N'Cable External Rotation',                 N'shoulders',                         N'rear_delts,upper_back'),
    (N'Double Kettlebell Push Press',            N'shoulders',                         N'triceps,traps,quads,glutes'),
    (N'Kettlebell Halo',                         N'shoulders',                         N'traps,upper_back'),
    (N'Ring Face Pull',                          N'rear_delts',                        N'upper_back,traps'),
    (N'Seated Dumbbell Lateral Raise',           N'shoulders',                         N'traps'),
    (N'Single-Arm Kettlebell Bottoms-Up Press',  N'shoulders',                         N'triceps,forearms,abs'),
    (N'Single-Arm Kettlebell Push Press',        N'shoulders',                         N'triceps,traps,quads,glutes'),
    (N'Single-Arm Kettlebell Shoulder Press',    N'shoulders',                         N'triceps,traps,abs'),
    (N'Single-Arm Landmine Press',               N'shoulders',                         N'triceps,chest,abs'),
    (N'Smith Machine Shrug',                     N'traps',                             N'forearms'),
    (N'Cable Tricep Kickback',                   N'triceps',                           N''),
    (N'Close-Grip EZ-Bar Bench Press',           N'triceps',                           N'chest,shoulders'),
    (N'Close-Grip Incline Bench Press',          N'triceps',                           N'chest,shoulders'),
    (N'EZ-Bar Overhead Tricep Extension',        N'triceps',                           N''),
    (N'Ring Dip',                                N'triceps,chest',                     N'shoulders,abs');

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
    THROW 50000, 'V116: muscles name an exercise that is not in the library', 1;
