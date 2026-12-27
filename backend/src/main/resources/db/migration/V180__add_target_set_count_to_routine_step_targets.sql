-- How many sets a person plans for a step of a self-paced routine (Nate, Dec 25): "3 sets of 55 lb x 8".
-- One more of that person's own numbers, beside the weight and reps already here. Null: no number of
-- sets, which is every target written before this, and it still applies to each set.
--
-- A timed routine repeats with its rounds and never reads this.
IF NOT EXISTS (SELECT 1 FROM sys.columns
               WHERE name = 'target_set_count' AND object_id = OBJECT_ID('routine_step_targets'))
BEGIN
    ALTER TABLE routine_step_targets ADD target_set_count INT NULL
        CONSTRAINT CK_routine_step_targets_set_count CHECK (target_set_count IS NULL OR target_set_count > 0);
END
