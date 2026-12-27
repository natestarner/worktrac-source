-- How-to videos for the exercises V210 added (exercise_videos, V94), from
-- docs/exercise-videos/library-videos-2026-12-27-batch-5.csv.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, video_id NVARCHAR(11) NOT NULL, start_seconds INT NULL, source_label NVARCHAR(100) NOT NULL);
INSERT INTO @map (name, video_id, start_seconds, source_label) VALUES
    (N'Lateral Shuffle', N'mziPKITnPeQ', NULL, N'Get Healthy U'),
    (N'Fast Feet', N'eT5M1goPDhY', 3, N'Live Lean TV'),
    (N'Heisman', N'bnNzFLV48eo', 1, N'FitOrbit'),
    (N'Line Hops', N'5z_SGopNdco', NULL, N'The Strength Code'),
    (N'Pogo Jump', N'j0nl5dWuqN4', NULL, N'Runna'),
    (N'Single-Leg Hop', N'oIYpflMEraQ', NULL, N'Rehab My Patient'),
    (N'Step Jack', N'88By_8Rd7mM', NULL, N'WeShape'),
    (N'Squat Jack', N'LK3jSsdQ7M4', 3, N'FitnessBlender'),
    (N'Pop Squat', N'FyKI1hBNoEI', 5, N'Bodybuilding.com'),
    (N'Marching in Place', N'9jsUJPgUw6I', NULL, N'Runna'),
    (N'Front Kick', N'HIp4ia63i5o', 4, N'Live Lean TV'),
    (N'Standing Punches', N'TLGpGfocVoY', NULL, N'PT Direct'),
    (N'Standing Crunch', N'IqU06UsPp1k', 2, N'Leap Fitness'),
    (N'Plank Up-Down', N'3Wn0-JyAZm8', NULL, N'Urbacise'),
    (N'Plank Hip Dip', N'em4gADvYvMA', 5, N'Health'),
    (N'Plank to Pike', N'G-2oFuWRgNI', 4, N'Well+Good'),
    (N'Plank Drag', N'iXtAv61NEIo', NULL, N'Runna'),
    (N'Push-up to Side Plank', N'o2Qek4N2ea8', 6, N'Howcast'),
    (N'Side Plank Dip', N'9AntSHKxHlA', NULL, N'Your House Fitness'),
    (N'Side Plank Reach-Through', N'KJqO2H9LOVE', NULL, N'ReQuest Physical Therapy'),
    (N'Superman Swimmer', N'XydDDn_Rngw', 2, N'Leap Fitness'),
    (N'Toe Touch Crunch', N'NR4k8hJfs-8', 14, N'trainwell'),
    (N'Straight-Arm Sit-up', N'P2-ZuSIFcW8', NULL, N'Functional Bodybuilding'),
    (N'Tuck to Extend', N'HR_1AqBmVAU', 4, N'Joanna Soh'),
    (N'Alternating Leg Lower', N'3uqsd2heb0w', NULL, N'Lauren Saracione'),
    (N'Lying Hip Raise', N'OQUpxjdSuSM', 2, N'Live Lean TV'),
    (N'Lying Leg Circles', N'ohi2ruA3e1k', NULL, N'soolisAI'),
    (N'Dumbbell March', N'6WJNH_Btnzc', NULL, N'Fight Fitness'),
    (N'Dumbbell Clean', N'8r44xv_Aqbw', NULL, N'CrossFit'),
    (N'Dumbbell Burpee', N'QfYr_83JdgI', NULL, N'PureGym'),
    (N'Dumbbell Woodchop', N'Rf-2l8Z40dg', 4, N'Live Lean TV'),
    (N'Around the World', N'HiCEQXn7mSM', NULL, N'Renato Nanay Jr'),
    (N'B-Stance Squat', N'1nHvRdwRAa4', NULL, N'Dr. Susie Spirlock'),
    (N'Glute Bridge Chest Press', N'G5bpbXDmpQI', NULL, N'Elite Health & Fitness'),
    (N'Reverse-Grip Chest Press', N'LsVgv2WZhi8', 1, N'Thundrbro'),
    (N'Reverse-Grip Dumbbell Row', N'JkEvP11A5IM', NULL, N'Allyssa LaScala'),
    (N'Wide Dumbbell Row', N'cJohd8PwJCw', NULL, N'Jacob Zemer'),
    (N'Seesaw Row', N'sEbX-IK1En0', NULL, N'XP360 Strength & Conditioning');

INSERT INTO exercise_videos (exercise_id, video_id, start_seconds, source_label)
SELECT e.id, m.video_id, m.start_seconds, m.source_label
FROM @map m
JOIN exercises e ON e.name = m.name AND e.account_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM exercise_videos v WHERE v.exercise_id = e.id);

IF EXISTS (
    SELECT 1 FROM @map m
    WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = m.name AND e.account_id IS NULL)
)
    THROW 50000, 'V214: a video names an exercise that is not in the library', 1;
