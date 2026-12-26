-- How far a timed set went, and the unit it was entered in ('mi', 'km', or 'm' on a rower). Both null
-- on every set before this and on every set logged without a distance, which stays optional. The time
-- is duration_seconds, as always; pace is worked out from the two and never stored.
--
-- Each set keeps its own unit, as weight does, so History always reads as it was entered.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('workout_sets') AND name = 'distance')
BEGIN
    ALTER TABLE workout_sets ADD distance DECIMAL(8,2) NULL, distance_unit NVARCHAR(2) NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_workout_sets_distance')
BEGIN
    ALTER TABLE workout_sets ADD CONSTRAINT CK_workout_sets_distance
        CHECK ((distance IS NULL AND distance_unit IS NULL)
            OR (distance > 0 AND distance_unit IS NOT NULL AND distance_unit IN (N'mi', N'km', N'm')));
END
GO
