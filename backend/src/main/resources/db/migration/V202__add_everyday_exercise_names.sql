-- Names people use at home and in creators' workout videos ("lawnmower pull", "ham curl"), which Nate asked for
-- on 2026-12-27. 97 names for 51 exercises. By V117's rule, only names search did not already find, plus a
-- few plain words ("Chest Press", "Shoulder Press", "Hip Bridge") so their common version leads, as "Squat" does.
-- "Close-Grip Row" finds Dumbbell Row, then Seated Cable Row by its longer name. Left out for meaning different things to different
-- people: Commandos, Up-Downs, Toe Touches, Around the World, Snow Angels, Knee Hugs, Chest Opener.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, aliases NVARCHAR(1000) NOT NULL);
INSERT INTO @map (name, aliases) VALUES
    (N'Single-Arm Dumbbell Row',          N'Lawnmower Pull|Lawnmower Row|Lawn Mower|Dead-Stop Row|Single-Arm Bent-Over Row|Single-Arm Back Row'),
    (N'Dumbbell Row',                     N'Back Row|Close-Grip Row|Neutral-Grip Row|Bent-Over Dumbbell Row'),
    (N'Seated Cable Row',                 N'Close-Grip Cable Row'),
    (N'Dumbbell Bench Press',             N'Chest Press|Dumbbell Chest Press|Flat Dumbbell Press'),
    (N'Dumbbell Overhead Press',          N'Shoulder Press|Narrow Shoulder Press|Neutral-Grip Shoulder Press'),
    (N'Single-Arm Dumbbell Bench Press',  N'Single-Arm Chest Press'),
    (N'Close-Grip Dumbbell Press',        N'Close-Grip Chest Press|Narrow Chest Press|Narrow Press|Neutral-Grip Chest Press|Squeeze Press'),
    (N'Renegade Row',                     N'Plank Row'),
    (N'Dumbbell Squat',                   N'Suitcase Squat'),
    (N'Lateral Lunge',                    N'Lateral Squat|Side Squat'),
    (N'Lying Leg Raise',                  N'Leg Lower|Double Leg Lower|Leg Drop'),
    (N'Dumbbell Bicep Curl',              N'Supinated Curl|Wide Curl'),
    (N'Dumbbell Rear Delt Fly',           N'Back Fly|Rear Fly|Bent-Over Lateral Raise'),
    (N'V-Up',                             N'Jackknives'),
    (N'Superman',                         N'Supermen'),
    (N'Reverse Lunge',                    N'Step-Back Lunge|Back Lunge|Backward Lunge'),
    (N'Dumbbell Kickstand Deadlift',      N'Staggered Deadlift|Staggered-Stance RDL|Kickstand Romanian Deadlift'),
    (N'Burpee',                           N'No-Jump Burpee|Squat Thrust'),
    (N'Weighted Sit-up',                  N'Dumbbell Sit-up'),
    (N'Lying Leg Curl',                   N'Ham Curl'),
    (N'Heel Touch',                       N'Oblique Heel Tap'),
    (N'Split Squat',                      N'Stationary Lunge|In-Place Lunge'),
    (N'Bulgarian Split Squat',            N'Bench Split Squat|Bulgarian Lunge'),
    (N'Scissor Kick',                     N'Scissor Chop'),
    (N'Machine Glute Kickback',           N'Butt Blaster'),
    (N'Dumbbell Lateral Raise',           N'Lat Raise|Side Delt Raise'),
    (N'Reverse Nordic Curl',              N'Natural Leg Extension'),
    (N'Heel-Elevated Squat',              N'Slant Board Squat|Heel Lifted Squat'),
    (N'Straight-Arm Pulldown',            N'Lat Prayer|Cable Pullover|Rope Pullover'),
    (N'Preacher Curl',                    N'Scott Curl'),
    (N'Plank',                            N'Low Plank'),
    (N'Inchworm',                         N'Walkout|Plank Walkout'),
    (N'Air Squat',                        N'Chair Squat|Sit-to-Stand'),
    (N'Bench Dip',                        N'Chair Dip|Couch Dip'),
    (N'Jump Rope',                        N'Double Unders|Ghost Rope'),
    (N'Jumping Jack',                     N'Step-Out Jack|Half Jack|Low-Impact Jack'),
    (N'Bear Plank Hold',                  N'Beast Hold'),
    (N'Battle Ropes',                     N'Battle Rope Waves'),
    (N'Kettlebell Halo',                  N'Dumbbell Halo'),
    (N'Pallof Press',                     N'Dumbbell Pallof Press'),
    (N'Step-Up to Balance',               N'Step-Up Knee Drive|Power Step-Up'),
    (N'Standing Hip Abduction',           N'Standing Leg Abduction|Standing Leg Lift'),
    (N'Glute Kickback',                   N'Leg Kickback'),
    (N'Reverse Tabletop Hold',            N'Crab Hold'),
    (N'Russian Twist',                    N'Seated Twist|Mason Twist'),
    (N'Glute Bridge',                     N'Hip Bridge|Butt Bridge|Pelvic Lift|Pelvic Thrust'),
    (N'Squat Jump',                       N'Jumping Squat'),
    (N'Jump Lunge',                       N'Scissor Jump|Lunge Hop'),
    (N'Cable Tricep Pushdown',            N'Pushdown'),
    (N'Bird Dog',                         N'Opposite Arm and Leg Raise'),
    (N'Cat-Cow',                          N'Standing Cat-Cow');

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
    THROW 50000, 'V202: an alias names an exercise that is not in the library', 1;
