-- Other names for the exercises V210 added, by V117's rule: only names search
-- would not already find. V202 gave Jumping Jack the step-out names; they belong to Step Jack.
DECLARE @gone TABLE (name NVARCHAR(200) NOT NULL, alias NVARCHAR(200) NOT NULL);
INSERT INTO @gone (name, alias) VALUES
    (N'Jumping Jack', N'Step-Out Jack'),
    (N'Jumping Jack', N'Low-Impact Jack');

DELETE a FROM exercise_aliases a
JOIN exercises e ON e.id = a.exercise_id AND e.account_id IS NULL
JOIN @gone g ON g.name = e.name AND g.alias = a.alias;

DECLARE @map TABLE (name NVARCHAR(200) NOT NULL, aliases NVARCHAR(1000) NOT NULL);
INSERT INTO @map (name, aliases) VALUES
    (N'Lateral Shuffle',           N'Side Shuffle|Lateral Shuffle Touchdown|Defensive Slide'),
    (N'Fast Feet',                 N'Quick Feet|Football Run'),
    (N'Heisman',                   N'Heisman Run'),
    (N'Line Hops',                 N'Lateral Hops|Side-to-Side Hops|Front-to-Back Hops|Line Jumps'),
    (N'Pogo Jump',                 N'Ankle Hop'),
    (N'Single-Leg Hop',            N'Single-Leg Jump|One-Leg Hop'),
    (N'Step Jack',                 N'Step-Out Jack|Low-Impact Jumping Jack'),
    (N'Squat Jack',                N'Plyo Squat Jack'),
    (N'Pop Squat',                 N'In-and-Out Squat'),
    (N'Marching in Place',         N'High Knee March'),
    (N'Front Kick',                N'Standing Kick'),
    (N'Standing Punches',          N'Shadow Boxing|Jab Cross|Air Punches'),
    (N'Standing Crunch',           N'Standing Knee to Elbow|Standing Bicycle|Standing Ab Crunch'),
    (N'Plank Up-Down',             N'Walking Plank|Commando Plank|Plank to Push-up'),
    (N'Plank Hip Dip',             N'Plank Hip Tap|Plank Twist'),
    (N'Plank Drag',                N'Dumbbell Pull-Through'),
    (N'Push-up to Side Plank',     N'T Push-up|Push-up with Rotation'),
    (N'Side Plank Dip',            N'Side Plank Hip Drop|Side Plank Hip Lift'),
    (N'Side Plank Reach-Through',  N'Side Plank Rotation|Side Plank Thread the Needle|Side Plank Twist'),
    (N'Superman Swimmer',          N'Pilates Swimming|Alternating Superman'),
    (N'Toe Touch Crunch',          N'Lying Toe Touch|Toe Reach'),
    (N'Straight-Arm Sit-up',       N'Overhead Sit-up|Straight-Leg Sit-up'),
    (N'Tuck to Extend',            N'Floor Knee Tuck|Seated In and Out|Seated Leg Tuck'),
    (N'Alternating Leg Lower',     N'Single-Leg Lower|Alternating Leg Drop'),
    (N'Lying Hip Raise',           N'Vertical Hip Raise|Heels to Heaven'),
    (N'Dumbbell March',            N'Farmer''s March|Weighted March'),
    (N'Dumbbell Clean',            N'Dumbbell Hang Clean|Dumbbell Power Clean'),
    (N'Dumbbell Burpee',           N'Weighted Burpee'),
    (N'Dumbbell Woodchop',         N'Dumbbell Wood Chopper|Weighted Woodchop'),
    (N'Around the World',          N'Dumbbell Snow Angel'),
    (N'Glute Bridge Chest Press',  N'Bridge Press|Hips-Up Chest Press'),
    (N'Reverse-Grip Dumbbell Row', N'Underhand Dumbbell Row|Supinated Dumbbell Row'),
    (N'Wide Dumbbell Row',         N'Dumbbell Rear Delt Row|Dumbbell High Row|Wide-Grip Dumbbell Row'),
    (N'Seesaw Row',                N'Alternating Dumbbell Row|Alternating Bent-Over Row');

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
    SELECT 1 FROM (SELECT name FROM @map UNION SELECT name FROM @gone) m
    WHERE NOT EXISTS (SELECT 1 FROM exercises e WHERE e.name = m.name AND e.account_id IS NULL)
)
    THROW 50000, 'V212: an alias names an exercise that is not in the library', 1;
