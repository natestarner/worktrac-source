-- Other names for the V115 exercises that lifters actually type, in V96's shape ('|'-separated), and
-- the names of the candidates left out as duplicates, added to the exercise they duplicate.
--
-- A source name (RepDB's or Muscle & Strength's) is an alias only where search would NOT already find
-- the exercise from it: search matches every typed word inside the name, so "Close Grip Push Up"
-- finds "Close-Grip Push-up" without help, while "Knee Push Ups" ("ups") or "Yates Row" need one.
--
-- "Sissy Squat" was an alias of Weighted Sissy Squat (V100); it is now the bodyweight exercise's own
-- name (V115), so the alias goes first. Same hygiene as V96/V100: no alias is another library
-- exercise's name or sits on two exercises (LibraryExerciseAliasesTest), and the migration throws on
-- a name that matches nothing.
DELETE a
FROM exercise_aliases AS a
JOIN exercises AS e ON e.id = a.exercise_id AND e.account_id IS NULL
WHERE e.name = N'Weighted Sissy Squat' AND a.alias = N'Sissy Squat';

DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, aliases NVARCHAR(1000) NOT NULL);
INSERT INTO @map (name, aliases) VALUES
    -- the new exercises
    (N'Archer Pull-up',                          N'Archer Pull Ups'),
    (N'Close-Grip Pull-up',                      N'Close-Grip Pull-Ups'),
    (N'Reverse-Grip Barbell Row',                N'Underhand Barbell Row|Yates Row|Reverse Grip Bent Over Row'),
    (N'Reverse-Grip Lat Pulldown',               N'Underhand Lat Pulldown|Supinated Lat Pulldown'),
    (N'Reverse-Grip Smith Machine Row',          N'Underhand Smith Machine Row|Smith Machine Reverse Grip Bent Over Row|Reverse Grip Smith Machine Bent-Over Row'),
    (N'Smith Machine Row',                       N'Smith Machine Bent Over Row'),
    (N'V-Bar Lat Pulldown',                      N'V-Grip Pulldown'),
    (N'Barbell Drag Curl',                       N'Body Drag Curl'),
    (N'Barbell Preacher Curl',                   N'Straight Bar Preacher Curl'),
    (N'Barbell Wrist Curl',                      N'Seated Barbell Wrist Curl'),
    (N'Cable Wrist Curl',                        N'Seated Cable Wrist Curl'),
    (N'Close-Grip Barbell Curl',                 N'Close Grip Standing Barbell Curl'),
    (N'Dumbbell Reverse Wrist Curl',             N'Wrist Extension|Seated Reverse Grip Dumbbell Wrist Curl'),
    (N'Plate Pinch',                             N'Plate Pinch Hold|Pinch Grip Hold|Weight Plate Pinches'),
    (N'Preacher Hammer Curl',                    N'Dumbbell Hammer Preacher Curl'),
    (N'Single-Arm Hammer Curl',                  N'One-Arm Standing Hammer Curl'),
    (N'Wrist Roller',                            N'Forearm Roller|Wrist Rollers'),
    (N'Kettlebell Floor Press',                  N'Double Kettlebell Floor Press'),
    (N'Single-Arm Kettlebell Floor Press',       N'One Arm Kettlebell Floor Press'),
    (N'Straight Bar Dip',                        N'Straight Bar Dips'),
    (N'Dumbbell Side Bend',                      N'Dumbbell Side Bends'),
    (N'Exercise Ball Knee Tuck',                 N'Swiss Ball Knee Tuck|Ball Jackknife|Stability Ball Knee Tuck'),
    (N'Kettlebell Windmill',                     N'Kettlebell Windmills'),
    (N'Pallof Press',                            N'Anti-Rotation Press|Cable Pallof Press'),
    (N'Barbell Clean and Jerk',                  N'Clean & Jerk'),
    (N'Double Kettlebell Snatch',                N'Double Kettlebell Swing Snatch'),
    (N'Kettlebell Sumo Deadlift High Pull',      N'SDHP'),
    (N'Single-Arm Kettlebell Swing',             N'One Arm Kettlebell Swing'),
    (N'Back Extension',                          N'45-Degree Back Extension|Roman Chair Back Extension|Hyperextension'),
    (N'Banded Glute Bridge',                     N'Mini Band Glute Bridge'),
    (N'Glute Kickback',                          N'Donkey Kick|Quadruped Glute Kickback'),
    (N'Kettlebell Single-Leg Deadlift',          N'1 Kettlebell Single Leg Deadlift'),
    (N'Nordic Hamstring Curl',                   N'Nordics'),
    (N'Single-Leg Romanian Deadlift',            N'Single-Leg RDL|Single Leg One Dumbbell Deadlift'),
    (N'Barbell Calf Raise',                      N'Standing Barbell Calf Raise'),
    (N'Barbell Sumo Squat',                      N'Wide-Stance Squat'),
    (N'Bodyweight Calf Raise',                   N'Bodyweight Standing Calf Raise'),
    (N'Exercise Ball Wall Squat',                N'Swiss Ball Wall Squat|Stability Ball Wall Squat'),
    (N'Forward Lunge',                           N'Bodyweight Lunge'),
    (N'Pistol Squat',                            N'Single-Leg Squat|Bodyweight Pistol Squat'),
    (N'Reverse Lunge',                           N'Rear Lunge|Bodyweight Reverse Lunge'),
    (N'Single-Arm Kettlebell Front Squat',       N'Offset Kettlebell Front Squat|One Arm Kettlebell Front Squat|Offset Single Kettlebell Front Squat'),
    (N'Split Squat',                             N'Static Lunge'),
    (N'Step-Up',                                 N'Bodyweight Step-Up|Step Ups'),
    (N'Zercher Squat',                           N'Zerchers Squat'),
    (N'Close-Grip Push-up',                      N'Narrow Push-up|Close Grip Push Ups'),
    (N'Decline Push-up',                         N'Feet-Elevated Push-up'),
    (N'Exercise Ball Push-up',                   N'Swiss Ball Push-up|Feet-on-Ball Push-up|Stability Ball Push-Up'),
    (N'Knee Push-up',                            N'Kneeling Push-up|Knee Push Ups'),
    (N'Wall Push-up',                            N'Wall Push Ups'),
    (N'Band Pull-Apart',                         N'Resistance Band Pull-Apart'),
    (N'Banded Overhead Press',                   N'Band Shoulder Press|Banded Standing Shoulder Press'),
    (N'Cable External Rotation',                 N'Rotator Cuff External Rotation'),
    (N'Ring Face Pull',                          N'Face Pulls on Rings'),
    (N'Single-Arm Kettlebell Bottoms-Up Press',  N'One-Arm Kettlebell Bottoms-Up Press|Standing One Arm Bottoms Up Kettlebell Press'),
    (N'Single-Arm Kettlebell Push Press',        N'One Arm Kettlebell Push Press'),
    (N'Single-Arm Kettlebell Shoulder Press',    N'Kettlebell Military Press|One Arm Kettlebell Shoulder Press|Standing One Arm Kettlebell Press'),
    (N'Single-Arm Landmine Press',               N'One-Arm Landmine Press'),
    (N'EZ-Bar Overhead Tricep Extension',        N'EZ-Bar French Press|Standing Overhead EZ Bar Tricep Extension'),
    (N'Ring Dip',                                N'Ring Dips'),
    -- the duplicates left out, as other names of the exercise they duplicate
    (N'Box Squat',                               N'Barbell Box Squat'),
    (N'Cable Front Raise',                       N'Straight-Bar Cable Front Raise'),
    (N'Chest Dip',                               N'Weighted Dip|Weighted Chest Dip'),
    (N'Dumbbell Overhead Press',                 N'Seated Dumbbell Shoulder Press|Seated Dumbbell Press'),
    (N'Dumbbell Rear Delt Fly',                  N'Bent-Over Reverse Fly|Dumbbell Reverse Fly'),
    (N'Overhead Dumbbell Tricep Extension',      N'Seated Dumbbell Tricep Extension'),
    (N'Pull-up',                                 N'Wide-Grip Pull-up|Weighted Pull-up'),
    (N'Standing Calf Raise',                     N'Standing Machine Calf Raise|Machine Calf Raise');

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
    THROW 50000, 'V117: an alias names an exercise that is not in the library', 1;
