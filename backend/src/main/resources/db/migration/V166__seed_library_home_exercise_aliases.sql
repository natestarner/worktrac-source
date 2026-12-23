-- Other names for the V164 exercises, by V117's rule: only names search would not already find. Plus
-- Jackknife Sit-up, left out of V164 as the same movement as V-Up.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, aliases NVARCHAR(1000) NOT NULL);
INSERT INTO @map (name, aliases) VALUES
    (N'Banded Squat',                    N'Resistance Band Squat'),
    (N'Banded Hip Thrust',               N'Resistance Band Hip Thrust'),
    (N'Banded Romanian Deadlift',        N'Banded RDL|Resistance Band RDL'),
    (N'Banded Row',                      N'Resistance Band Row|Band Row'),
    (N'Banded Bicep Curl',               N'Resistance Band Curl|Band Curl'),
    (N'Banded Push-up',                  N'Resistance Band Push-up|Band-Resisted Push-up'),
    (N'Banded Pallof Press',             N'Band Pallof Press|Band Anti-Rotation Press'),
    (N'Banded Pull-Through',             N'Band Pull-Through|Resistance Band Pull-Through'),
    (N'Banded Fire Hydrant',             N'Mini Band Fire Hydrant'),
    (N'Banded Seated Hip Abduction',     N'Seated Band Hip Abduction'),
    (N'Banded External Rotation',        N'Band External Rotation|Resistance Band External Rotation'),
    (N'Banded Terminal Knee Extension',  N'TKE|Band Terminal Knee Extension'),
    (N'Band-Assisted Pull-up',           N'Banded Pull-up|Resistance Band Pull-up'),
    (N'Clamshell',                       N'Clam|Side-Lying Clam'),
    (N'Fire Hydrant',                    N'Quadruped Hip Abduction'),
    (N'Side-Lying Hip Abduction',        N'Side Leg Raise|Side-Lying Leg Raise'),
    (N'Side-Lying Hip Adduction',        N'Inner Thigh Lift|Inner Thigh Raise'),
    (N'Single-Leg Calf Raise',           N'One-Leg Calf Raise'),
    (N'Reverse Nordic Curl',             N'Reverse Nordic'),
    (N'Handstand Push-up',               N'HSPU|Wall Handstand Push-up'),
    (N'Deficit Push-up',                 N'Deep Push-up'),
    (N'Negative Pull-up',                N'Eccentric Pull-up|Pull-up Negative'),
    (N'Neutral-Grip Pull-up',            N'Hammer-Grip Pull-up|Parallel-Grip Pull-up'),
    (N'Scapular Pull-up',                N'Scap Pull-up|Scapular Pull'),
    (N'Muscle-up',                       N'Bar Muscle-up|Muscleup'),
    (N'Ring Row',                        N'Ring Inverted Row|Rings Inverted Row'),
    (N'Exercise Ball Leg Curl',          N'Swiss Ball Leg Curl|Stability Ball Leg Curl|Swiss Ball Hamstring Curl|Stability Ball Hamstring Curl'),
    (N'Exercise Ball Hip Bridge',        N'Swiss Ball Hip Bridge|Stability Ball Hip Bridge|Swiss Ball Glute Bridge|Stability Ball Glute Bridge'),
    (N'Exercise Ball Pike',              N'Swiss Ball Pike|Stability Ball Pike'),
    (N'Decline Crunch',                  N'Decline Bench Crunch'),
    (N'Heel Touch',                      N'Heel Tap|Alternating Heel Touch|Lying Heel Touch'),
    (N'Windshield Wiper',                N'Lying Windshield Wiper|Floor Wiper'),
    (N'Kettlebell Deadlift',             N'KB Deadlift'),
    (N'Single-Arm Kettlebell Row',       N'One-Arm Kettlebell Row|Kettlebell Row'),
    (N'Kettlebell Swing Clean',          N'Kettlebell Clean|Single-Arm Kettlebell Clean'),
    (N'Kettlebell Tibialis Raise',       N'Tibialis Raise|Tib Raise'),
    (N'Pilates Kneeling Side Kick',      N'Kneeling Side Kick'),
    (N'Pilates Leg Pull Front',          N'Leg Pull Front'),
    (N'Pilates Leg Pull Back',           N'Leg Pull Back|Supine Leg Pull'),
    (N'Pilates Roll-Over',               N'Pilates Rollover'),
    (N'Downward Dog to Plank',           N'Plank to Downward Dog|Down Dog to Plank'),
    (N'Downward Dog to Upward Dog',      N'Down Dog to Up Dog|Up Dog to Down Dog'),
    (N'Downward Dog to Knee Drive',      N'Down Dog Knee Drive'),
    (N'V-Up',                            N'Jackknife Sit-up|Jackknife');

INSERT INTO exercise_aliases (exercise_id, alias)
SELECT e.id, LTRIM(RTRIM(s.value))
FROM @map AS m
JOIN exercises AS e ON e.name = m.name AND e.account_id IS NULL
CROSS APPLY STRING_SPLIT(m.aliases, '|') AS s
WHERE LTRIM(RTRIM(s.value)) <> ''
  AND NOT EXISTS (
      SELECT 1 FROM exercise_aliases a
      WHERE a.exercise_id = e.id AND a.alias = LTRIM(RTRIM(s.value))
  );

IF EXISTS (
    SELECT 1 FROM @map m
    WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = m.name AND e.account_id IS NULL)
)
    THROW 50000, 'V166: an alias names an exercise that is not in the library', 1;
