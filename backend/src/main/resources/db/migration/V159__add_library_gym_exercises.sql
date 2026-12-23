-- 34 more library exercises (460 -> 494): gym machines, cables, and barbell and dumbbell staples.
-- Approved by Nate on 2026-12-23 as batch 1 of three (docs/exercise-library-expansion.md has all
-- three lists). 33 have a RepDB drawing; Machine Calf Extension, asked for by a user, is in no form in
-- RepDB and has its own drawing. It is the machine you sit in, legs out, pressing a foot plate: not
-- Seated Calf Raise (knees bent under a pad), so it is its own row rather than another name.
--
-- Naming, load_type and idempotence as V115. Every one counts reps. Muscles are V160, other names V161.
INSERT INTO exercises (account_id, name, tracking_type, load_type)
SELECT NULL, x.name, x.tracking_type, x.load_type
FROM (VALUES
    (N'Machine Calf Extension',          'strength', 'external'),
    (N'Donkey Calf Raise Machine',       'strength', 'external'),
    (N'Single-Leg Press',                'strength', 'external'),
    (N'Horizontal Leg Press',            'strength', 'external'),
    (N'Single-Leg Lying Leg Curl',       'strength', 'external'),
    (N'Machine Glute Bridge',            'strength', 'external'),
    (N'Seated Dip Machine',              'strength', 'external'),
    (N'Machine Back Extension',          'strength', 'external'),
    (N'Machine Crunch',                  'strength', 'external'),
    (N'Captain''s Chair Knee Raise',     'strength', 'bodyweight'),
    (N'Captain''s Chair Leg Raise',      'strength', 'bodyweight'),
    (N'Single-Arm Lat Pulldown',         'strength', 'external'),
    (N'Cable Hammer Curl',               'strength', 'external'),
    (N'Cable Glute Kickback',            'strength', 'external'),
    (N'Smith Machine Hip Thrust',        'strength', 'external'),
    (N'Smith Machine Romanian Deadlift', 'strength', 'external'),
    (N'Smith Machine Reverse Lunge',     'strength', 'external'),
    (N'Smith Machine Good Morning',      'strength', 'external'),
    (N'Rack Pull',                       'strength', 'external'),
    (N'Paused Squat',                    'strength', 'external'),
    (N'Paused Deadlift',                 'strength', 'external'),
    (N'Landmine Press',                  'strength', 'external'),
    (N'Hang Power Clean',                'strength', 'external'),
    (N'Hang Snatch',                     'strength', 'external'),
    (N'Push Jerk',                       'strength', 'external'),
    (N'Reverse-Grip Barbell Curl',       'strength', 'external'),
    (N'Dumbbell Calf Raise',             'strength', 'external'),
    (N'Dumbbell Hip Thrust',             'strength', 'external'),
    (N'Dumbbell Sumo Squat',             'strength', 'external'),
    (N'Dumbbell Front Squat',            'strength', 'external'),
    (N'Dumbbell Snatch',                 'strength', 'external'),
    (N'Dumbbell Push Press',             'strength', 'external'),
    (N'Dumbbell Clean and Press',        'strength', 'external'),
    (N'Dumbbell Skull Crusher',          'strength', 'external')
) AS x(name, tracking_type, load_type)
WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = x.name AND e.account_id IS NULL);
