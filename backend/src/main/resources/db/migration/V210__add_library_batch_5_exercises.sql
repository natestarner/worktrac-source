-- 38 more library exercises: the moves Nourish Move Love and other workout creators use most that the
-- library lacked (Nate, 2026-12-27).
--
-- Naming, load_type and idempotence as V115: footwork cardio counts toward no
-- muscle, like High Knees (V127). Muscles are V211, other names V212.
INSERT INTO exercises (account_id, name, tracking_type, load_type, counts_toward_muscles, distance_style)
SELECT NULL, x.name, x.tracking_type, x.load_type, x.counts_toward_muscles, x.distance_style
FROM (VALUES
    (N'Lateral Shuffle',            'duration', 'bodyweight', 0, NULL),
    (N'Fast Feet',                  'duration', 'bodyweight', 0, NULL),
    (N'Heisman',                    'duration', 'bodyweight', 0, NULL),
    (N'Line Hops',                  'duration', 'bodyweight', 0, NULL),
    (N'Pogo Jump',                  'strength', 'bodyweight', 1, NULL),
    (N'Single-Leg Hop',             'strength', 'bodyweight', 1, NULL),
    (N'Step Jack',                  'duration', 'bodyweight', 0, NULL),
    (N'Squat Jack',                 'strength', 'bodyweight', 1, NULL),
    (N'Pop Squat',                  'strength', 'bodyweight', 1, NULL),
    (N'Marching in Place',          'duration', 'bodyweight', 0, NULL),
    (N'Front Kick',                 'strength', 'bodyweight', 1, NULL),
    (N'Standing Punches',           'duration', 'bodyweight', 0, NULL),
    (N'Standing Crunch',            'strength', 'bodyweight', 1, NULL),
    (N'Plank Up-Down',              'strength', 'bodyweight', 1, NULL),
    (N'Plank Hip Dip',              'strength', 'bodyweight', 1, NULL),
    (N'Plank to Pike',              'strength', 'bodyweight', 1, NULL),
    (N'Plank Drag',                 'strength', 'external', 1, NULL),
    (N'Push-up to Side Plank',      'strength', 'bodyweight', 1, NULL),
    (N'Side Plank Dip',             'strength', 'bodyweight', 1, NULL),
    (N'Side Plank Reach-Through',   'strength', 'bodyweight', 1, NULL),
    (N'Superman Swimmer',           'strength', 'bodyweight', 1, NULL),
    (N'Toe Touch Crunch',           'strength', 'bodyweight', 1, NULL),
    (N'Straight-Arm Sit-up',        'strength', 'bodyweight', 1, NULL),
    (N'Tuck to Extend',             'strength', 'bodyweight', 1, NULL),
    (N'Alternating Leg Lower',      'strength', 'bodyweight', 1, NULL),
    (N'Lying Hip Raise',            'strength', 'bodyweight', 1, NULL),
    (N'Lying Leg Circles',          'strength', 'bodyweight', 1, NULL),
    (N'Dumbbell March',             'strength', 'external', 1, NULL),
    (N'Dumbbell Clean',             'strength', 'external', 1, NULL),
    (N'Dumbbell Burpee',            'strength', 'external', 1, NULL),
    (N'Dumbbell Woodchop',          'strength', 'external', 1, NULL),
    (N'Around the World',           'strength', 'external', 1, NULL),
    (N'B-Stance Squat',             'strength', 'external', 1, NULL),
    (N'Glute Bridge Chest Press',   'strength', 'external', 1, NULL),
    (N'Reverse-Grip Chest Press',   'strength', 'external', 1, NULL),
    (N'Reverse-Grip Dumbbell Row',  'strength', 'external', 1, NULL),
    (N'Wide Dumbbell Row',          'strength', 'external', 1, NULL),
    (N'Seesaw Row',                 'strength', 'external', 1, NULL)
) AS x(name, tracking_type, load_type, counts_toward_muscles, distance_style)
WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = x.name AND e.account_id IS NULL);
