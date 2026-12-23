-- Muscles worked for the 49 exercises V164 added, in V93's shape and by V93's rules: primary is what
-- the movement is FOR, secondary the real helpers only, matched to each one's closest relative.
-- There is no code for the shin, so Kettlebell Tibialis Raise is under calves, the lower leg.
DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, prim NVARCHAR(200) NOT NULL, sec NVARCHAR(200) NOT NULL);
INSERT INTO @map (name, prim, sec) VALUES
    (N'Banded Squat',                    N'quads,glutes', N'hamstrings,abductors'),
    (N'Banded Hip Thrust',               N'glutes', N'hamstrings,abductors'),
    (N'Banded Romanian Deadlift',        N'hamstrings,glutes', N'lower_back'),
    (N'Banded Row',                      N'upper_back,lats', N'biceps,rear_delts'),
    (N'Banded Bicep Curl',               N'biceps', N'forearms'),
    (N'Banded Push-up',                  N'chest', N'triceps,shoulders,abs'),
    (N'Banded Pallof Press',             N'abs,obliques', N''),
    (N'Banded Pull-Through',             N'glutes,hamstrings', N'lower_back'),
    (N'Banded Fire Hydrant',             N'glutes,abductors', N''),
    (N'Banded Seated Hip Abduction',     N'abductors,glutes', N''),
    (N'Banded External Rotation',        N'shoulders', N'rear_delts'),
    (N'Banded Terminal Knee Extension',  N'quads', N''),
    (N'Band-Assisted Pull-up',           N'lats', N'biceps,upper_back,forearms'),
    (N'Clamshell',                       N'glutes,abductors', N''),
    (N'Fire Hydrant',                    N'glutes,abductors', N''),
    (N'Side-Lying Hip Abduction',        N'abductors,glutes', N''),
    (N'Side-Lying Hip Adduction',        N'adductors', N''),
    (N'Single-Leg Calf Raise',           N'calves', N''),
    (N'Cossack Squat',                   N'quads,glutes,adductors', N'hamstrings'),
    (N'Shrimp Squat',                    N'quads,glutes', N'hamstrings,adductors'),
    (N'Reverse Nordic Curl',             N'quads', N'hip_flexors,abs'),
    (N'Bodyweight Good Morning',         N'hamstrings,lower_back', N'glutes'),
    (N'Handstand Push-up',               N'shoulders,triceps', N'traps,abs'),
    (N'Archer Push-up',                  N'chest', N'triceps,shoulders,abs'),
    (N'Deficit Push-up',                 N'chest', N'triceps,shoulders,abs'),
    (N'Negative Pull-up',                N'lats', N'biceps,upper_back,forearms'),
    (N'Neutral-Grip Pull-up',            N'lats', N'biceps,upper_back,forearms'),
    (N'Scapular Pull-up',                N'upper_back,lats', N'traps,forearms'),
    (N'Muscle-up',                       N'lats,chest', N'triceps,upper_back,biceps,shoulders'),
    (N'Ring Row',                        N'upper_back,lats', N'biceps,rear_delts,forearms'),
    (N'Exercise Ball Leg Curl',          N'hamstrings', N'glutes,calves'),
    (N'Exercise Ball Hip Bridge',        N'glutes', N'hamstrings'),
    (N'Exercise Ball Pike',              N'abs', N'hip_flexors,shoulders'),
    (N'Decline Crunch',                  N'abs', N'obliques'),
    (N'Heel Touch',                      N'obliques,abs', N''),
    (N'Hanging Pike',                    N'abs,hip_flexors', N'obliques,forearms'),
    (N'Windshield Wiper',                N'obliques,abs', N'hip_flexors'),
    (N'Kettlebell Deadlift',             N'glutes,hamstrings', N'quads,lower_back'),
    (N'Single-Arm Kettlebell Row',       N'lats,upper_back', N'biceps,rear_delts'),
    (N'Kettlebell Swing Clean',          N'glutes,hamstrings', N'shoulders,traps,forearms'),
    (N'Kettlebell Tibialis Raise',       N'calves', N''),
    (N'Pilates Kneeling Side Kick',      N'abductors,glutes', N'obliques'),
    (N'Pilates Leg Pull Front',          N'abs,glutes', N'shoulders'),
    (N'Pilates Leg Pull Back',           N'glutes,abs', N'triceps,hip_flexors'),
    (N'Pilates Roll-Over',               N'abs', N'hip_flexors'),
    (N'Pilates Side Bend',               N'obliques', N'shoulders'),
    (N'Downward Dog to Plank',           N'shoulders,abs', N''),
    (N'Downward Dog to Upward Dog',      N'abs,shoulders', N''),
    (N'Downward Dog to Knee Drive',      N'abs,hip_flexors', N'');

INSERT INTO exercise_muscles (exercise_id, muscle_code, role)
SELECT e.id, LTRIM(RTRIM(s.value)), r.role
FROM @map AS m
JOIN exercises AS e ON e.name = m.name AND e.account_id IS NULL
CROSS APPLY (VALUES ('primary', m.prim), ('secondary', m.sec)) AS r(role, list)
CROSS APPLY STRING_SPLIT(r.list, ',') AS s
WHERE LTRIM(RTRIM(s.value)) <> ''
  AND NOT EXISTS (
      SELECT 1 FROM exercise_muscles em
      WHERE em.exercise_id = e.id AND em.muscle_code = LTRIM(RTRIM(s.value))
  );

IF EXISTS (
    SELECT 1 FROM @map m
    WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = m.name AND e.account_id IS NULL)
)
    THROW 50000, 'V160: muscles name an exercise that is not in the library', 1;
