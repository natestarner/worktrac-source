-- 49 more library exercises (494 -> 543): bands, bodyweight, exercise ball, rings, kettlebell, Pilates
-- and yoga flows. Batch 2 of three, approved by Nate on 2026-12-23 (docs/exercise-library-expansion.md
-- has all three lists). Each has a RepDB drawing but Banded Bicep Curl, whose RepDB drawing is a leg
-- curl. Jackknife Sit-up was on the list and is V-Up, so it is another name of that instead (V166).
--
-- Naming, load_type and idempotence as V115; band work is 'bodyweight', as in V108 and V128. The three
-- Downward Dog flows are Time exercises that count toward no muscle, like Downward Dog to Low Lunge
-- (V128); the rest count reps, the Pilates moves included. Muscles are V165, other names V166.
INSERT INTO exercises (account_id, name, tracking_type, load_type, counts_toward_muscles)
SELECT NULL, x.name, x.tracking_type, x.load_type, x.counts_toward_muscles
FROM (VALUES
    (N'Banded Squat',                    'strength', 'bodyweight', 1),
    (N'Banded Hip Thrust',               'strength', 'bodyweight', 1),
    (N'Banded Romanian Deadlift',        'strength', 'bodyweight', 1),
    (N'Banded Row',                      'strength', 'bodyweight', 1),
    (N'Banded Bicep Curl',               'strength', 'bodyweight', 1),
    (N'Banded Push-up',                  'strength', 'bodyweight', 1),
    (N'Banded Pallof Press',             'strength', 'bodyweight', 1),
    (N'Banded Pull-Through',             'strength', 'bodyweight', 1),
    (N'Banded Fire Hydrant',             'strength', 'bodyweight', 1),
    (N'Banded Seated Hip Abduction',     'strength', 'bodyweight', 1),
    (N'Banded External Rotation',        'strength', 'bodyweight', 1),
    (N'Banded Terminal Knee Extension',  'strength', 'bodyweight', 1),
    (N'Band-Assisted Pull-up',           'strength', 'bodyweight', 1),
    (N'Clamshell',                       'strength', 'bodyweight', 1),
    (N'Fire Hydrant',                    'strength', 'bodyweight', 1),
    (N'Side-Lying Hip Abduction',        'strength', 'bodyweight', 1),
    (N'Side-Lying Hip Adduction',        'strength', 'bodyweight', 1),
    (N'Single-Leg Calf Raise',           'strength', 'bodyweight', 1),
    (N'Cossack Squat',                   'strength', 'bodyweight', 1),
    (N'Shrimp Squat',                    'strength', 'bodyweight', 1),
    (N'Reverse Nordic Curl',             'strength', 'bodyweight', 1),
    (N'Bodyweight Good Morning',         'strength', 'bodyweight', 1),
    (N'Handstand Push-up',               'strength', 'bodyweight', 1),
    (N'Archer Push-up',                  'strength', 'bodyweight', 1),
    (N'Deficit Push-up',                 'strength', 'bodyweight', 1),
    (N'Negative Pull-up',                'strength', 'bodyweight', 1),
    (N'Neutral-Grip Pull-up',            'strength', 'bodyweight', 1),
    (N'Scapular Pull-up',                'strength', 'bodyweight', 1),
    (N'Muscle-up',                       'strength', 'bodyweight', 1),
    (N'Ring Row',                        'strength', 'bodyweight', 1),
    (N'Exercise Ball Leg Curl',          'strength', 'bodyweight', 1),
    (N'Exercise Ball Hip Bridge',        'strength', 'bodyweight', 1),
    (N'Exercise Ball Pike',              'strength', 'bodyweight', 1),
    (N'Decline Crunch',                  'strength', 'bodyweight', 1),
    (N'Heel Touch',                      'strength', 'bodyweight', 1),
    (N'Hanging Pike',                    'strength', 'bodyweight', 1),
    (N'Windshield Wiper',                'strength', 'bodyweight', 1),
    (N'Kettlebell Deadlift',             'strength', 'external', 1),
    (N'Single-Arm Kettlebell Row',       'strength', 'external', 1),
    (N'Kettlebell Swing Clean',          'strength', 'external', 1),
    (N'Kettlebell Tibialis Raise',       'strength', 'external', 1),
    (N'Pilates Kneeling Side Kick',      'strength', 'bodyweight', 1),
    (N'Pilates Leg Pull Front',          'strength', 'bodyweight', 1),
    (N'Pilates Leg Pull Back',           'strength', 'bodyweight', 1),
    (N'Pilates Roll-Over',               'strength', 'bodyweight', 1),
    (N'Pilates Side Bend',               'strength', 'bodyweight', 1),
    (N'Downward Dog to Plank',           'duration', 'bodyweight', 0),
    (N'Downward Dog to Upward Dog',      'duration', 'bodyweight', 0),
    (N'Downward Dog to Knee Drive',      'duration', 'bodyweight', 0)
) AS x(name, tracking_type, load_type, counts_toward_muscles)
WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = x.name AND e.account_id IS NULL);
