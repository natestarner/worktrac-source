-- The drawings of the exercises V210 added (exercise_images, V110), in V162's shape. Pieced together
-- by code from the library's own drawings, which come from RepDB, "Exercise data by RepDB (repdb.co)", credited in the app's Help.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL PRIMARY KEY, image_key NVARCHAR(100) NOT NULL);
INSERT INTO @map (name, image_key) VALUES
    (N'Lateral Shuffle',            N'lateral-shuffle'),
    (N'Fast Feet',                  N'fast-feet'),
    (N'Heisman',                    N'heisman'),
    (N'Line Hops',                  N'line-hops'),
    (N'Pogo Jump',                  N'pogo-jump'),
    (N'Single-Leg Hop',             N'single-leg-hop'),
    (N'Step Jack',                  N'step-jack'),
    (N'Squat Jack',                 N'squat-jack'),
    (N'Pop Squat',                  N'pop-squat'),
    (N'Marching in Place',          N'marching-in-place'),
    (N'Front Kick',                 N'front-kick'),
    (N'Standing Punches',           N'standing-punches'),
    (N'Standing Crunch',            N'standing-crunch'),
    (N'Plank Up-Down',              N'plank-up-down'),
    (N'Plank Hip Dip',              N'plank-hip-dip'),
    (N'Plank to Pike',              N'plank-to-pike'),
    (N'Plank Drag',                 N'plank-drag'),
    (N'Push-up to Side Plank',      N'push-up-to-side-plank'),
    (N'Side Plank Dip',             N'side-plank-dip'),
    (N'Side Plank Reach-Through',   N'side-plank-reach-through'),
    (N'Superman Swimmer',           N'superman-swimmer'),
    (N'Toe Touch Crunch',           N'toe-touch-crunch'),
    (N'Straight-Arm Sit-up',        N'straight-arm-sit-up'),
    (N'Tuck to Extend',             N'tuck-to-extend'),
    (N'Alternating Leg Lower',      N'alternating-leg-lower'),
    (N'Lying Hip Raise',            N'lying-hip-raise'),
    (N'Lying Leg Circles',          N'lying-leg-circles'),
    (N'Dumbbell March',             N'dumbbell-march'),
    (N'Dumbbell Clean',             N'dumbbell-clean'),
    (N'Dumbbell Burpee',            N'dumbbell-burpee'),
    (N'Dumbbell Woodchop',          N'dumbbell-woodchop'),
    (N'Around the World',           N'around-the-world'),
    (N'B-Stance Squat',             N'b-stance-squat'),
    (N'Glute Bridge Chest Press',   N'glute-bridge-chest-press'),
    (N'Reverse-Grip Chest Press',   N'reverse-grip-chest-press'),
    (N'Reverse-Grip Dumbbell Row',  N'reverse-grip-dumbbell-row'),
    (N'Wide Dumbbell Row',          N'wide-dumbbell-row'),
    (N'Seesaw Row',                 N'seesaw-row');

IF EXISTS (
    SELECT 1 FROM @map m
    WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = m.name AND e.account_id IS NULL)
)
    THROW 50000, 'V213: an image names an exercise that is not in the library', 1;

INSERT INTO exercise_images (exercise_id, image_key)
SELECT e.id, m.image_key
FROM @map AS m
JOIN exercises AS e ON e.name = m.name AND e.account_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM exercise_images i WHERE i.exercise_id = e.id);
