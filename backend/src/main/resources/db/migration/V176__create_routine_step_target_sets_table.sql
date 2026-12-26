-- A different target for each set of a routine step (Nate, Dec 25): "95 lb x 12, then 115 x 10, then
-- 135 x 8", planned ahead. On a timed routine a set is a round.
--
-- Position 1 STAYS on routine_step_targets, which is what every build so far reads and writes, so an
-- older app keeps showing and saving one target. This table holds positions 2 and up, and having any
-- row here is what "a different target each round" means: a step with none repeats its one target.
--
-- `position` rather than "round": the same rows can hold the sets of a self-paced step later. A row may
-- hold a weight, reps, or neither (a round left blank is still a round).
--
-- Cascades from the person's target row, which cascades from the step (V139), so taking out a step, a
-- routine or a person clears these too.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_step_target_sets')
BEGIN
    CREATE TABLE routine_step_target_sets (
        id              BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        step_target_id  BIGINT NOT NULL,
        position        INT NOT NULL,
        target_weight   DECIMAL(6,2) NULL,
        target_reps     INT NULL,
        target_unit     NVARCHAR(2) NULL,
        CONSTRAINT FK_routine_step_target_sets_target FOREIGN KEY (step_target_id)
            REFERENCES routine_step_targets(id) ON DELETE CASCADE,
        CONSTRAINT CK_routine_step_target_sets_position
            CHECK (position >= 2),
        CONSTRAINT CK_routine_step_target_sets_unit
            CHECK ((target_weight IS NULL AND target_unit IS NULL)
                OR (target_weight IS NOT NULL AND target_unit IN ('lb', 'kg'))),
        CONSTRAINT CK_routine_step_target_sets_reps
            CHECK (target_reps IS NULL OR target_reps > 0)
    );
END
GO

-- One row per position, and how a target's rows are read.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_routine_step_target_sets_target_position' AND object_id = OBJECT_ID('routine_step_target_sets'))
BEGIN
    CREATE UNIQUE INDEX UX_routine_step_target_sets_target_position
        ON routine_step_target_sets(step_target_id, position);
END
GO
