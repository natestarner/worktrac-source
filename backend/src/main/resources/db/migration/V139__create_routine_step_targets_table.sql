-- Everyone's own targets (phase 2a): a person's own weight and reps for one step of a routine. The
-- ONE home for targets from now on, on every routine, family or not, the creator's included, and
-- trainer programs' too (Nate, Dec 4: "change Pro now rather than later").
--
-- What everyone shares lives on the step (routine_exercises: the exercise, its order, and from phase
-- 3 its time and rest). What is personal lives here. Distance, calories and the rest of cardio later
-- add columns to these two tables, not new homes.
--
-- routine_exercise_id cascades with its step, so a step taken out of a routine takes everybody's
-- targets for it, and deleting a routine (or its person) clears them through the step.
--
-- ⚠️ person_id is a SOFT reference, with no foreign key, like routine_runs.routine_id (V133): a
-- cascade from people would be a second path from people to this table (people -> routines ->
-- routine_exercises -> here), which SQL Server refuses, and a NO ACTION key would make deleting a
-- person fail whenever they have a target on somebody else's family routine. PersonService.remove
-- deletes the person's rows itself. Every query here still filters by person.
--
-- The unit is stamped beside the weight and the pair is checked, exactly as V77 does on
-- routine_exercises, for the same reason: a weight must never be reinterpreted when the account's
-- default unit changes, and a half-written target renders as a number with no idea what it means.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_step_targets')
BEGIN
    CREATE TABLE routine_step_targets (
        id                   BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        routine_exercise_id  BIGINT NOT NULL,
        person_id            BIGINT NOT NULL,
        target_weight        DECIMAL(6,2) NULL,
        target_reps          INT NULL,
        target_unit          NVARCHAR(2) NULL,
        CONSTRAINT FK_routine_step_targets_step FOREIGN KEY (routine_exercise_id)
            REFERENCES routine_exercises(id) ON DELETE CASCADE,
        CONSTRAINT CK_routine_step_targets_unit
            CHECK ((target_weight IS NULL AND target_unit IS NULL)
                OR (target_weight IS NOT NULL AND target_unit IN ('lb', 'kg'))),
        CONSTRAINT CK_routine_step_targets_reps
            CHECK (target_reps IS NULL OR target_reps > 0)
    );
END
GO

-- One row per person per step.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_routine_step_targets_step_person' AND object_id = OBJECT_ID('routine_step_targets'))
BEGIN
    CREATE UNIQUE INDEX UX_routine_step_targets_step_person
        ON routine_step_targets(routine_exercise_id, person_id);
END

-- The Routines list reads one person's targets in one statement, keyed on the person.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_routine_step_targets_person' AND object_id = OBJECT_ID('routine_step_targets'))
BEGIN
    CREATE INDEX IX_routine_step_targets_person
        ON routine_step_targets(person_id)
        INCLUDE (routine_exercise_id, target_weight, target_reps, target_unit);
END
GO

-- The targets V77 put on the step, copied in once as the routine's own person's. From here on they
-- are not read or written; the columns stay (additive data) and can be dropped by a later migration.
-- Only steps that carry a target: almost none do, since the builder's target fields have been hidden
-- since #369, so this copies trainer programs and little else.
INSERT INTO routine_step_targets (routine_exercise_id, person_id, target_weight, target_reps, target_unit)
SELECT re.id, r.person_id, re.target_weight, re.target_reps, re.target_unit
FROM routine_exercises re
JOIN routines r ON r.id = re.routine_id
WHERE (re.target_weight IS NOT NULL OR re.target_reps IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM routine_step_targets t
                  WHERE t.routine_exercise_id = re.id AND t.person_id = r.person_id);
GO
