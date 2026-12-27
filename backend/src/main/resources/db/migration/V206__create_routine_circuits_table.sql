-- Several circuits in one routine (Dec 2026): the Workout can hold more than one group of exercises, each
-- with its own name, rounds and rest. Before this it was one group, repeated `routines.rounds` times.
--
--   sort_order                the circuit's place in the Workout, from 0
--   name                      what the person called it; NULL shows as "Circuit 1", "Circuit 2"
--   rounds                    how many times it plays
--   one_at_a_time             0: every exercise once, then the next round. 1: every set of the first
--                             exercise, then of the next (straight sets)
--   round_rest_seconds        the rest between its rounds; NULL is none
--   round_rest_until_ready    1: wait for a tap between rounds instead of a timed rest
--   rest_after_seconds        the rest before the next circuit; NULL is none. Unused on the last one
--   rest_after_until_ready    1: wait for a tap before the next circuit
--   source_circuit_id         on a routine added from a link, the circuit it was copied from, so an update
--                             can say which one changed. A SOFT reference, like routine_exercises.source_step_id
--
-- A routine whose Workout is one plain group has NO rows here and keeps using routines.rounds, so nothing
-- is converted and an older app plays it as it always has (RoutineCircuits says when rows are needed).
--
-- The id lasts as long as the circuit does, through reordering and renaming, like a step's.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_circuits')
BEGIN
    CREATE TABLE routine_circuits (
        id                      BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        routine_id              BIGINT NOT NULL,
        sort_order              INT NOT NULL,
        name                    NVARCHAR(30) NULL,
        rounds                  INT NOT NULL CONSTRAINT DF_routine_circuits_rounds DEFAULT 1,
        one_at_a_time           BIT NOT NULL CONSTRAINT DF_routine_circuits_one_at_a_time DEFAULT 0,
        round_rest_seconds      INT NULL,
        round_rest_until_ready  BIT NOT NULL CONSTRAINT DF_routine_circuits_round_rest_until_ready DEFAULT 0,
        rest_after_seconds      INT NULL,
        rest_after_until_ready  BIT NOT NULL CONSTRAINT DF_routine_circuits_rest_after_until_ready DEFAULT 0,
        source_circuit_id       BIGINT NULL,
        CONSTRAINT FK_routine_circuits_routine FOREIGN KEY (routine_id)
            REFERENCES routines(id) ON DELETE CASCADE,
        CONSTRAINT CK_routine_circuits_rounds CHECK (rounds BETWEEN 1 AND 20),
        CONSTRAINT CK_routine_circuits_rests CHECK (
            (round_rest_seconds IS NULL OR round_rest_seconds BETWEEN 1 AND 3599)
            AND (rest_after_seconds IS NULL OR rest_after_seconds BETWEEN 1 AND 3599))
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_routine_circuits_routine' AND object_id = OBJECT_ID('routine_circuits'))
BEGIN
    CREATE INDEX IX_routine_circuits_routine ON routine_circuits(routine_id, sort_order);
END
GO
