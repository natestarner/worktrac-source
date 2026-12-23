-- The drawings of the 34 exercises V159 added (exercise_images, V110), in V118's shape: files are
-- frontend/public/exercise-images/<key>.webp, with the player's larger copy in exercise-images-512/.
--
-- Made outside this repo (huddle-exercise-thumbnails, crosswalk.csv) by code only, from RepDB's flat
-- drawings, "Exercise data by RepDB (repdb.co)", credited in the app's Help. Two are pieced together
-- from RepDB parts: Machine Calf Extension (RepDB has none) from Leg Extension with a drawn foot plate,
-- and Smith Machine Good Morning (RepDB draws a squat) from its machine and Barbell Good Morning.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL PRIMARY KEY, image_key NVARCHAR(100) NOT NULL);
INSERT INTO @map (name, image_key) VALUES
    (N'Machine Calf Extension',          N'machine-calf-extension'),
    (N'Donkey Calf Raise Machine',       N'donkey-calf-raise-machine'),
    (N'Single-Leg Press',                N'single-leg-press'),
    (N'Horizontal Leg Press',            N'horizontal-leg-press'),
    (N'Single-Leg Lying Leg Curl',       N'single-leg-lying-leg-curl'),
    (N'Machine Glute Bridge',            N'machine-glute-bridge'),
    (N'Seated Dip Machine',              N'seated-dip-machine'),
    (N'Machine Back Extension',          N'machine-back-extension'),
    (N'Machine Crunch',                  N'machine-crunch'),
    (N'Captain''s Chair Knee Raise',     N'captain-s-chair-knee-raise'),
    (N'Captain''s Chair Leg Raise',      N'captain-s-chair-leg-raise'),
    (N'Single-Arm Lat Pulldown',         N'single-arm-lat-pulldown'),
    (N'Cable Hammer Curl',               N'cable-hammer-curl'),
    (N'Cable Glute Kickback',            N'cable-glute-kickback'),
    (N'Smith Machine Hip Thrust',        N'smith-machine-hip-thrust'),
    (N'Smith Machine Romanian Deadlift', N'smith-machine-romanian-deadlift'),
    (N'Smith Machine Reverse Lunge',     N'smith-machine-reverse-lunge'),
    (N'Smith Machine Good Morning',      N'smith-machine-good-morning'),
    (N'Rack Pull',                       N'rack-pull'),
    (N'Paused Squat',                    N'paused-squat'),
    (N'Paused Deadlift',                 N'paused-deadlift'),
    (N'Landmine Press',                  N'landmine-press'),
    (N'Hang Power Clean',                N'hang-power-clean'),
    (N'Hang Snatch',                     N'hang-snatch'),
    (N'Push Jerk',                       N'push-jerk'),
    (N'Reverse-Grip Barbell Curl',       N'reverse-grip-barbell-curl'),
    (N'Dumbbell Calf Raise',             N'dumbbell-calf-raise'),
    (N'Dumbbell Hip Thrust',             N'dumbbell-hip-thrust'),
    (N'Dumbbell Sumo Squat',             N'dumbbell-sumo-squat'),
    (N'Dumbbell Front Squat',            N'dumbbell-front-squat'),
    (N'Dumbbell Snatch',                 N'dumbbell-snatch'),
    (N'Dumbbell Push Press',             N'dumbbell-push-press'),
    (N'Dumbbell Clean and Press',        N'dumbbell-clean-and-press'),
    (N'Dumbbell Skull Crusher',          N'dumbbell-skull-crusher');

IF EXISTS (
    SELECT 1 FROM @map m
    WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = m.name AND e.account_id IS NULL)
)
    THROW 50000, 'V162: an image names an exercise that is not in the library', 1;

INSERT INTO exercise_images (exercise_id, image_key)
SELECT e.id, m.image_key
FROM @map AS m
JOIN exercises AS e ON e.name = m.name AND e.account_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM exercise_images i WHERE i.exercise_id = e.id);
