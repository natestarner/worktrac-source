-- The drawings of the exercises V190 added (exercise_images, V110), in V162's shape. All from RepDB's flat
-- drawings, restyled or pieced together by code, "Exercise data by RepDB (repdb.co)", credited in the app's Help.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL PRIMARY KEY, image_key NVARCHAR(100) NOT NULL);
INSERT INTO @map (name, image_key) VALUES
    (N'Seated Dumbbell Overhead Press',             N'seated-dumbbell-overhead-press'),
    (N'Seated Overhead Dumbbell Tricep Extension',  N'seated-overhead-dumbbell-tricep-extension'),
    (N'Seated Smith Machine Shoulder Press',        N'seated-smith-machine-shoulder-press'),
    (N'Wide-Grip Pull-up',                          N'wide-grip-pull-up'),
    (N'Leg Press Calf Raise',                       N'leg-press-calf-raise'),
    (N'Incline Treadmill Walk',                     N'incline-treadmill-walk'),
    (N'Dumbbell Bulgarian Split Squat',             N'dumbbell-bulgarian-split-squat'),
    (N'Dumbbell Walking Lunge',                     N'dumbbell-walking-lunge'),
    (N'Sled Pull',                                  N'sled-pull'),
    (N'Sandbag Lunge',                              N'sandbag-lunge'),
    (N'Incline Machine Chest Press',                N'incline-machine-chest-press'),
    (N'Standing Leg Curl',                          N'standing-leg-curl'),
    (N'Belt Squat',                                 N'belt-squat'),
    (N'Machine High Row',                           N'machine-high-row'),
    (N'Cable Hip Abduction',                        N'cable-hip-abduction'),
    (N'Low-to-High Cable Fly',                      N'low-to-high-cable-fly'),
    (N'Banded Lateral Raise',                       N'banded-lateral-raise'),
    (N'Banded Chest Press',                         N'banded-chest-press'),
    (N'Banded Lat Pulldown',                        N'banded-lat-pulldown'),
    (N'Banded Tricep Pushdown',                     N'banded-tricep-pushdown'),
    (N'Banded Face Pull',                           N'banded-face-pull'),
    (N'Banded Leg Curl',                            N'banded-leg-curl'),
    (N'Glute-Ham Raise',                            N'glute-ham-raise'),
    (N'Curtsy Lunge',                               N'curtsy-lunge'),
    (N'Frog Pump',                                  N'frog-pump'),
    (N'Tibialis Raise',                             N'tibialis-raise'),
    (N'Burpee Broad Jump',                          N'burpee-broad-jump'),
    (N'Swim',                                       N'swim'),
    (N'Hike',                                       N'hike'),
    (N'Sprint',                                     N'sprint'),
    (N'Arm Circles',                                N'arm-circles'),
    (N'Wall Angel',                                 N'wall-angel'),
    (N'Open Book',                                  N'open-book'),
    (N'Upper Back Foam Roll',                       N'upper-back-foam-roll');

IF EXISTS (
    SELECT 1 FROM @map m
    WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = m.name AND e.account_id IS NULL)
)
    THROW 50000, 'V193: an image names an exercise that is not in the library', 1;

INSERT INTO exercise_images (exercise_id, image_key)
SELECT e.id, m.image_key
FROM @map AS m
JOIN exercises AS e ON e.name = m.name AND e.account_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM exercise_images i WHERE i.exercise_id = e.id);
