-- The drawings of the 49 exercises V164 added (exercise_images, V110), in V162's shape. All restyled by
-- code from RepDB's flat drawings, "Exercise data by RepDB (repdb.co)", credited in the app's Help.
-- Banded Bicep Curl is pieced together from Dumbbell Bicep Curl with a drawn band.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL PRIMARY KEY, image_key NVARCHAR(100) NOT NULL);
INSERT INTO @map (name, image_key) VALUES
    (N'Banded Squat',                    N'banded-squat'),
    (N'Banded Hip Thrust',               N'banded-hip-thrust'),
    (N'Banded Romanian Deadlift',        N'banded-romanian-deadlift'),
    (N'Banded Row',                      N'banded-row'),
    (N'Banded Bicep Curl',               N'banded-bicep-curl'),
    (N'Banded Push-up',                  N'banded-push-up'),
    (N'Banded Pallof Press',             N'banded-pallof-press'),
    (N'Banded Pull-Through',             N'banded-pull-through'),
    (N'Banded Fire Hydrant',             N'banded-fire-hydrant'),
    (N'Banded Seated Hip Abduction',     N'banded-seated-hip-abduction'),
    (N'Banded External Rotation',        N'banded-external-rotation'),
    (N'Banded Terminal Knee Extension',  N'banded-terminal-knee-extension'),
    (N'Band-Assisted Pull-up',           N'band-assisted-pull-up'),
    (N'Clamshell',                       N'clamshell'),
    (N'Fire Hydrant',                    N'fire-hydrant'),
    (N'Side-Lying Hip Abduction',        N'side-lying-hip-abduction'),
    (N'Side-Lying Hip Adduction',        N'side-lying-hip-adduction'),
    (N'Single-Leg Calf Raise',           N'single-leg-calf-raise'),
    (N'Cossack Squat',                   N'cossack-squat'),
    (N'Shrimp Squat',                    N'shrimp-squat'),
    (N'Reverse Nordic Curl',             N'reverse-nordic-curl'),
    (N'Bodyweight Good Morning',         N'bodyweight-good-morning'),
    (N'Handstand Push-up',               N'handstand-push-up'),
    (N'Archer Push-up',                  N'archer-push-up'),
    (N'Deficit Push-up',                 N'deficit-push-up'),
    (N'Negative Pull-up',                N'negative-pull-up'),
    (N'Neutral-Grip Pull-up',            N'neutral-grip-pull-up'),
    (N'Scapular Pull-up',                N'scapular-pull-up'),
    (N'Muscle-up',                       N'muscle-up'),
    (N'Ring Row',                        N'ring-row'),
    (N'Exercise Ball Leg Curl',          N'exercise-ball-leg-curl'),
    (N'Exercise Ball Hip Bridge',        N'exercise-ball-hip-bridge'),
    (N'Exercise Ball Pike',              N'exercise-ball-pike'),
    (N'Decline Crunch',                  N'decline-crunch'),
    (N'Heel Touch',                      N'heel-touch'),
    (N'Hanging Pike',                    N'hanging-pike'),
    (N'Windshield Wiper',                N'windshield-wiper'),
    (N'Kettlebell Deadlift',             N'kettlebell-deadlift'),
    (N'Single-Arm Kettlebell Row',       N'single-arm-kettlebell-row'),
    (N'Kettlebell Swing Clean',          N'kettlebell-swing-clean'),
    (N'Kettlebell Tibialis Raise',       N'kettlebell-tibialis-raise'),
    (N'Pilates Kneeling Side Kick',      N'pilates-kneeling-side-kick'),
    (N'Pilates Leg Pull Front',          N'pilates-leg-pull-front'),
    (N'Pilates Leg Pull Back',           N'pilates-leg-pull-back'),
    (N'Pilates Roll-Over',               N'pilates-roll-over'),
    (N'Pilates Side Bend',               N'pilates-side-bend'),
    (N'Downward Dog to Plank',           N'downward-dog-to-plank'),
    (N'Downward Dog to Upward Dog',      N'downward-dog-to-upward-dog'),
    (N'Downward Dog to Knee Drive',      N'downward-dog-to-knee-drive');

IF EXISTS (
    SELECT 1 FROM @map m
    WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = m.name AND e.account_id IS NULL)
)
    THROW 50000, 'V167: an image names an exercise that is not in the library', 1;

INSERT INTO exercise_images (exercise_id, image_key)
SELECT e.id, m.image_key
FROM @map AS m
JOIN exercises AS e ON e.name = m.name AND e.account_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM exercise_images i WHERE i.exercise_id = e.id);
