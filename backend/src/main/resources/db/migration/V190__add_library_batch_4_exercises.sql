-- 34 more library exercises, from the review Nate approved on 2026-12-27: common ones the library
-- lacked, and versions that shared one exercise with another (seated and standing dumbbell press).
-- Sets already logged stay on the exercise they were logged to.
--
-- Naming, load_type and idempotence as V115: band work is 'bodyweight'. Cardio, mobility and foam rolling
-- count toward no muscle (V127). distance_style as V177. Muscles are V191, other names V192.
INSERT INTO exercises (account_id, name, tracking_type, load_type, counts_toward_muscles, distance_style)
SELECT NULL, x.name, x.tracking_type, x.load_type, x.counts_toward_muscles, x.distance_style
FROM (VALUES
    (N'Seated Dumbbell Overhead Press',             'strength', 'external', 1, NULL),
    (N'Seated Overhead Dumbbell Tricep Extension',  'strength', 'external', 1, NULL),
    (N'Seated Smith Machine Shoulder Press',        'strength', 'external', 1, NULL),
    (N'Wide-Grip Pull-up',                          'strength', 'bodyweight', 1, NULL),
    (N'Leg Press Calf Raise',                       'strength', 'external', 1, NULL),
    (N'Incline Treadmill Walk',                     'duration', 'bodyweight', 0, N'pace'),
    (N'Dumbbell Bulgarian Split Squat',             'strength', 'external', 1, NULL),
    (N'Dumbbell Walking Lunge',                     'strength', 'external', 1, NULL),
    (N'Sled Pull',                                  'duration', 'external', 1, NULL),
    (N'Sandbag Lunge',                              'strength', 'external', 1, NULL),
    (N'Incline Machine Chest Press',                'strength', 'external', 1, NULL),
    (N'Standing Leg Curl',                          'strength', 'external', 1, NULL),
    (N'Belt Squat',                                 'strength', 'external', 1, NULL),
    (N'Machine High Row',                           'strength', 'external', 1, NULL),
    (N'Cable Hip Abduction',                        'strength', 'external', 1, NULL),
    (N'Low-to-High Cable Fly',                      'strength', 'external', 1, NULL),
    (N'Banded Lateral Raise',                       'strength', 'bodyweight', 1, NULL),
    (N'Banded Chest Press',                         'strength', 'bodyweight', 1, NULL),
    (N'Banded Lat Pulldown',                        'strength', 'bodyweight', 1, NULL),
    (N'Banded Tricep Pushdown',                     'strength', 'bodyweight', 1, NULL),
    (N'Banded Face Pull',                           'strength', 'bodyweight', 1, NULL),
    (N'Banded Leg Curl',                            'strength', 'bodyweight', 1, NULL),
    (N'Glute-Ham Raise',                            'strength', 'bodyweight', 1, NULL),
    (N'Curtsy Lunge',                               'strength', 'bodyweight', 1, NULL),
    (N'Frog Pump',                                  'strength', 'bodyweight', 1, NULL),
    (N'Tibialis Raise',                             'strength', 'bodyweight', 1, NULL),
    (N'Burpee Broad Jump',                          'strength', 'bodyweight', 1, NULL),
    (N'Swim',                                       'duration', 'bodyweight', 0, N'split'),
    (N'Hike',                                       'duration', 'bodyweight', 0, N'pace'),
    (N'Sprint',                                     'duration', 'bodyweight', 0, N'pace'),
    (N'Arm Circles',                                'duration', 'bodyweight', 0, NULL),
    (N'Wall Angel',                                 'strength', 'bodyweight', 0, NULL),
    (N'Open Book',                                  'duration', 'bodyweight', 0, NULL),
    (N'Upper Back Foam Roll',                       'duration', 'bodyweight', 0, NULL)
) AS x(name, tracking_type, load_type, counts_toward_muscles, distance_style)
WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = x.name AND e.account_id IS NULL);

-- Cardio like Jump Rope: shown with its muscles, not counted toward them.
UPDATE exercises SET counts_toward_muscles = 0
WHERE account_id IS NULL AND name IN (N'High Knees', N'Butt Kicks');
