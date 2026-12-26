-- What a person was aiming for on the day (Nate, Dec 25): their own targets for every step of a routine,
-- copied when the run opens. routine_step_targets only ever holds today's, so without this a target
-- raised next week would make last week's workout look short. Written once and never changed.
--
-- One row per set planned, `position` from 1. `set_count` is the step's planned sets, repeated on each of
-- its rows; null when the target has no number of sets.
--
-- routine_step_id is a SOFT reference, like routine_runs.routine_id and for the same reason: a run is
-- history and outlives the step. Everything here cascades from the run, which cascades from the person.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_run_targets')
BEGIN
    CREATE TABLE routine_run_targets (
        id               BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        routine_run_id   BIGINT NOT NULL,
        routine_step_id  BIGINT NOT NULL,
        position         INT NOT NULL,
        set_count        INT NULL,
        target_weight    DECIMAL(6,2) NULL,
        target_reps      INT NULL,
        target_unit      NVARCHAR(2) NULL,
        CONSTRAINT FK_routine_run_targets_run FOREIGN KEY (routine_run_id)
            REFERENCES routine_runs(id) ON DELETE CASCADE,
        CONSTRAINT CK_routine_run_targets_position CHECK (position >= 1)
    );
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_routine_run_targets_place' AND object_id = OBJECT_ID('routine_run_targets'))
BEGIN
    CREATE UNIQUE INDEX UX_routine_run_targets_place
        ON routine_run_targets(routine_run_id, routine_step_id, position);
END
