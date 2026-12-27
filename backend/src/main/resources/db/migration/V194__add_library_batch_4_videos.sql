-- How-to videos for the exercises V190 added (exercise_videos, V94), from
-- docs/exercise-videos/library-videos-2026-12-27-batch-4.csv. Bulgarian Split Squat's own video used
-- dumbbells, so it moves to Dumbbell Bulgarian Split Squat and the bodyweight one gets another.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, video_id NVARCHAR(11) NOT NULL, start_seconds INT NULL, source_label NVARCHAR(100) NOT NULL);
INSERT INTO @map (name, video_id, start_seconds, source_label) VALUES
    (N'Seated Dumbbell Overhead Press', N's_aK83TWYkA', 14, N'MuscleWiki'),
    (N'Seated Overhead Dumbbell Tricep Extension', N'kYnFH6nw210', NULL, N'Horton Barbell'),
    (N'Seated Smith Machine Shoulder Press', N'TUGLmtPI7Xg', 2, N'nutritioneering'),
    (N'Wide-Grip Pull-up', N'9A6NPVPzkqQ', NULL, N'All Strength Training'),
    (N'Leg Press Calf Raise', N'RFSe2KS6bDQ', 9, N'Jack Cooper'),
    (N'Incline Treadmill Walk', N'NAsObfFJXvE', NULL, N'Live Lean TV'),
    (N'Dumbbell Bulgarian Split Squat', N'uqI3GVwfToU', 6, N'Muscle & Strength'),
    (N'Bulgarian Split Squat', N'4-qkLYDckys', 3, N'Live Lean TV'),
    (N'Dumbbell Walking Lunge', N'_qSuiZ62vqI', 4, N'Live Lean TV'),
    (N'Sled Pull', N'WgRM2e5U6H0', 4, N'PureGym'),
    (N'Sandbag Lunge', N'MdbmUltyo5I', NULL, N'Core Blend Training'),
    (N'Incline Machine Chest Press', N'7_scLkTCwTU', NULL, N'Live Lean TV'),
    (N'Standing Leg Curl', N'rDRwAURNbzU', 3, N'Live Lean TV'),
    (N'Belt Squat', N'5xOmIwB0vCY', 3, N'KUAmblerRec'),
    (N'Machine High Row', N'beKbbq6NhWY', 3, N'Live Lean TV'),
    (N'Cable Hip Abduction', N'bGlm-qTnfTI', 3, N'Live Lean TV'),
    (N'Low-to-High Cable Fly', N'KFl3Re5UbPo', 3, N'Live Lean TV'),
    (N'Banded Lateral Raise', N'r3fiILGyq7w', NULL, N'Travis Tarrant'),
    (N'Banded Chest Press', N'POx0bVn823Q', 6, N'Home Gym Fitness Channel'),
    (N'Banded Lat Pulldown', N'VxCt-KKvzBQ', NULL, N'Hammer Fitness'),
    (N'Banded Tricep Pushdown', N'qjPN6ElNqpc', NULL, N'Rogue Fitness'),
    (N'Banded Face Pull', N'HDUqILav4e0', 4, N'WODFitters'),
    (N'Banded Leg Curl', N'-dwKh9QzoKc', 6, N'Home Gym Fitness Channel'),
    (N'Glute-Ham Raise', N'v1DJzwKUGg0', 3, N'Live Lean TV'),
    (N'Curtsy Lunge', N'6GCLb9JurOU', 3, N'BACK2BASICS'),
    (N'Frog Pump', N'L0nEfiTMTBI', 3, N'Live Lean TV'),
    (N'Tibialis Raise', N'UBTQmsuSWCk', 5, N'Movaia'),
    (N'Burpee Broad Jump', N'W5gc1Inyha0', NULL, N'Rox Lyfe'),
    (N'Swim', N'AQy_c30lNjI', 10, N'Global Triathlon Network'),
    (N'Hike', N'H1LzSF8uFJw', 2, N'Blackbird Mountain Guides'),
    (N'Sprint', N'6m_fjNhRhkY', 17, N'Outperform'),
    (N'Arm Circles', N'P3dzI9opLGE', 7, N'Made Possible Personal Training'),
    (N'Wall Angel', N'1UU4VvklQ44', NULL, N'Vive Health'),
    (N'Open Book', N'peeW19ofFUg', 6, N'Elite Performance Institute'),
    (N'Upper Back Foam Roll', N'C46yWn12JZY', 6, N'Movement As Medicine');

DELETE v FROM exercise_videos v
JOIN exercises e ON e.id = v.exercise_id AND e.account_id IS NULL
WHERE e.name = N'Bulgarian Split Squat' AND v.video_id = N'uqI3GVwfToU';

INSERT INTO exercise_videos (exercise_id, video_id, start_seconds, source_label)
SELECT e.id, m.video_id, m.start_seconds, m.source_label
FROM @map m
JOIN exercises e ON e.name = m.name AND e.account_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM exercise_videos v WHERE v.exercise_id = e.id);

IF EXISTS (
    SELECT 1 FROM @map m
    WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = m.name AND e.account_id IS NULL)
)
    THROW 50000, 'V194: a video names an exercise that is not in the library', 1;
