-- warmup: the person marked the set as a warm-up, after logging it, by tapping its number (Nate, Dec 26,
-- 2026). It stays in the workout and in History, and is left out of set counts, reps, volume, records,
-- targets and what the next set opens with. Null on every set before this and on every set not marked,
-- so nobody's totals move until they mark one.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('workout_sets') AND name = 'warmup')
BEGIN
    ALTER TABLE workout_sets ADD warmup BIT NULL;
END
