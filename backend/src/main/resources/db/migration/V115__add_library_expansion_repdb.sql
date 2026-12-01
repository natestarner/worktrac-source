-- 103 more library exercises (213 -> 316), reviewed with Nate on 2026-11-30. Each was picked because
-- RepDB's free dataset has a drawing of it (restyled by code like V111's) AND a how-to video can be
-- embedded (Muscle & Strength's own YouTube clip where it has one, otherwise a short demo from Live
-- Lean TV and a few other channels; V119). Thirteen candidates were left out as duplicates of
-- exercises the library already has (Wide-Grip Pull-up is Pull-up, Weighted Pull-up is Pull-up with
-- added weight, Seated Dumbbell Shoulder Press is Dumbbell Overhead Press, ...); their names became
-- aliases of those exercises instead (V117). Mobility stretches were left out by Nate's choice.
--
-- Huddle's naming, as V98: equipment first, "Single-Arm" for one-arm, Push-up/Pull-up spelling.
-- Their muscles are V116, other names V117, drawings V118, videos V119.
--
-- tracking_type and load_type are set here, on the row, because they are what the row IS: every
-- one is reps ('strength') except Plate Pinch, a timed hold like Dead Hang ('duration'); load_type
-- follows V108's rule (bodyweight when it is normally done with nothing in your hands, so the first
-- set starts at 0 "Added"), and the four band exercises are bodyweight too, since a band has no
-- number to enter.
--
-- Idempotent like V98 (WHERE NOT EXISTS on a library row of the same name). A household that already
-- made its own exercise with one of these names keeps it; search shows the household's row rather
-- than both (utils/exerciseSearch.js).
INSERT INTO exercises (account_id, name, tracking_type, load_type)
SELECT NULL, x.name, x.tracking_type, x.load_type
FROM (VALUES
    (N'Archer Pull-up',                          'strength', 'bodyweight'),
    (N'Behind-the-Neck Lat Pulldown',            'strength', 'external'),
    (N'Close-Grip Pull-up',                      'strength', 'bodyweight'),
    (N'Reverse-Grip Barbell Row',                'strength', 'external'),
    (N'Reverse-Grip Lat Pulldown',               'strength', 'external'),
    (N'Reverse-Grip Smith Machine Row',          'strength', 'external'),
    (N'Rope Climb',                              'strength', 'bodyweight'),
    (N'Smith Machine Row',                       'strength', 'external'),
    (N'V-Bar Lat Pulldown',                      'strength', 'external'),
    (N'Barbell Drag Curl',                       'strength', 'external'),
    (N'Barbell Preacher Curl',                   'strength', 'external'),
    (N'Barbell Wrist Curl',                      'strength', 'external'),
    (N'Cable Wrist Curl',                        'strength', 'external'),
    (N'Close-Grip Barbell Curl',                 'strength', 'external'),
    (N'Dumbbell Preacher Curl',                  'strength', 'external'),
    (N'Dumbbell Reverse Wrist Curl',             'strength', 'external'),
    (N'Plate Pinch',                             'duration', 'external'),
    (N'Preacher Hammer Curl',                    'strength', 'external'),
    (N'Single-Arm Hammer Curl',                  'strength', 'external'),
    (N'Wrist Roller',                            'strength', 'external'),
    (N'Barbell Pullover',                        'strength', 'external'),
    (N'Dumbbell Pullover',                       'strength', 'external'),
    (N'Incline Smith Machine Bench Press',       'strength', 'external'),
    (N'Kettlebell Floor Press',                  'strength', 'external'),
    (N'Paused Barbell Bench Press',              'strength', 'external'),
    (N'Single-Arm Kettlebell Floor Press',       'strength', 'external'),
    (N'Straight Bar Dip',                        'strength', 'bodyweight'),
    (N'Wide-Grip Barbell Bench Press',           'strength', 'external'),
    (N'Dragon Flag',                             'strength', 'bodyweight'),
    (N'Dumbbell Side Bend',                      'strength', 'external'),
    (N'Exercise Ball Knee Tuck',                 'strength', 'bodyweight'),
    (N'Kettlebell Windmill',                     'strength', 'external'),
    (N'Pallof Press',                            'strength', 'external'),
    (N'Superman',                                'strength', 'bodyweight'),
    (N'Barbell Clean and Jerk',                  'strength', 'external'),
    (N'Barbell Muscle Snatch',                   'strength', 'external'),
    (N'Barbell Split Jerk',                      'strength', 'external'),
    (N'Double Kettlebell Clean',                 'strength', 'external'),
    (N'Double Kettlebell Clean and Press',       'strength', 'external'),
    (N'Double Kettlebell Jerk',                  'strength', 'external'),
    (N'Double Kettlebell Snatch',                'strength', 'external'),
    (N'Kettlebell Sumo Deadlift High Pull',      'strength', 'external'),
    (N'Single-Arm Kettlebell Swing',             'strength', 'external'),
    (N'Back Extension',                          'strength', 'bodyweight'),
    (N'Banded Glute Bridge',                     'strength', 'bodyweight'),
    (N'Banded Good Morning',                     'strength', 'bodyweight'),
    (N'Barbell Glute Bridge',                    'strength', 'external'),
    (N'Deficit Deadlift',                        'strength', 'external'),
    (N'Dumbbell Deadlift',                       'strength', 'external'),
    (N'Glute Kickback',                          'strength', 'bodyweight'),
    (N'Kettlebell Single-Leg Deadlift',          'strength', 'external'),
    (N'Kettlebell Sumo Deadlift',                'strength', 'external'),
    (N'Nordic Hamstring Curl',                   'strength', 'bodyweight'),
    (N'Single-Leg Glute Bridge',                 'strength', 'bodyweight'),
    (N'Single-Leg Hip Thrust',                   'strength', 'bodyweight'),
    (N'Single-Leg Romanian Deadlift',            'strength', 'external'),
    (N'Barbell Bulgarian Split Squat',           'strength', 'external'),
    (N'Barbell Calf Raise',                      'strength', 'external'),
    (N'Barbell Reverse Lunge',                   'strength', 'external'),
    (N'Barbell Sumo Squat',                      'strength', 'external'),
    (N'Bodyweight Calf Raise',                   'strength', 'bodyweight'),
    (N'Donkey Calf Raise',                       'strength', 'bodyweight'),
    (N'Dumbbell Split Squat',                    'strength', 'external'),
    (N'Exercise Ball Wall Squat',                'strength', 'bodyweight'),
    (N'Forward Lunge',                           'strength', 'bodyweight'),
    (N'Hack Squat Calf Raise',                   'strength', 'external'),
    (N'Kettlebell Goblet Squat',                 'strength', 'external'),
    (N'Kettlebell Reverse Lunge',                'strength', 'external'),
    (N'Pistol Squat',                            'strength', 'bodyweight'),
    (N'Reverse Lunge',                           'strength', 'bodyweight'),
    (N'Single-Arm Kettlebell Front Squat',       'strength', 'external'),
    (N'Sissy Squat',                             'strength', 'bodyweight'),
    (N'Smith Machine Bulgarian Split Squat',     'strength', 'external'),
    (N'Smith Machine Front Squat',               'strength', 'external'),
    (N'Split Squat',                             'strength', 'bodyweight'),
    (N'Step-Up',                                 'strength', 'bodyweight'),
    (N'Zercher Squat',                           'strength', 'external'),
    (N'Close-Grip Push-up',                      'strength', 'bodyweight'),
    (N'Decline Push-up',                         'strength', 'bodyweight'),
    (N'Exercise Ball Push-up',                   'strength', 'bodyweight'),
    (N'Knee Push-up',                            'strength', 'bodyweight'),
    (N'Ring Push-up',                            'strength', 'bodyweight'),
    (N'Spiderman Push-up',                       'strength', 'bodyweight'),
    (N'Wall Push-up',                            'strength', 'bodyweight'),
    (N'Band Pull-Apart',                         'strength', 'bodyweight'),
    (N'Banded Overhead Press',                   'strength', 'bodyweight'),
    (N'Barbell Front Raise',                     'strength', 'external'),
    (N'Behind-the-Back Barbell Shrug',           'strength', 'external'),
    (N'Cable External Rotation',                 'strength', 'external'),
    (N'Double Kettlebell Push Press',            'strength', 'external'),
    (N'Kettlebell Halo',                         'strength', 'external'),
    (N'Ring Face Pull',                          'strength', 'bodyweight'),
    (N'Seated Dumbbell Lateral Raise',           'strength', 'external'),
    (N'Single-Arm Kettlebell Bottoms-Up Press',  'strength', 'external'),
    (N'Single-Arm Kettlebell Push Press',        'strength', 'external'),
    (N'Single-Arm Kettlebell Shoulder Press',    'strength', 'external'),
    (N'Single-Arm Landmine Press',               'strength', 'external'),
    (N'Smith Machine Shrug',                     'strength', 'external'),
    (N'Cable Tricep Kickback',                   'strength', 'external'),
    (N'Close-Grip EZ-Bar Bench Press',           'strength', 'external'),
    (N'Close-Grip Incline Bench Press',          'strength', 'external'),
    (N'EZ-Bar Overhead Tricep Extension',        'strength', 'external'),
    (N'Ring Dip',                                'strength', 'bodyweight')
) AS x(name, tracking_type, load_type)
WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = x.name AND e.account_id IS NULL);
