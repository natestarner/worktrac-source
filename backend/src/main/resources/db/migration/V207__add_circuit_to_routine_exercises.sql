-- Which circuit a Workout step belongs to (V206). NULL on every step of a routine with no rows in
-- routine_circuits, and on warm-up and cool-down steps, which play once and are in no circuit.
--
-- A 2.4 server knows nothing of this column, so a step it adds to a routine with circuits has NULL here:
-- it is read as part of the circuit of the step before it (RoutineCircuits#of), never dropped.
--
-- NO ACTION, not SET NULL: a routine's delete already reaches routine_exercises and routine_circuits by
-- CASCADE, and SQL Server refuses a second cascading path between them (error 1785). Deleting a routine
-- removes both in one statement, which NO ACTION allows. The app lets go of a circuit's steps before it
-- deletes the circuit.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'circuit_id')
BEGIN
    ALTER TABLE routine_exercises ADD circuit_id BIGINT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_routine_exercises_circuit')
BEGIN
    ALTER TABLE routine_exercises
        ADD CONSTRAINT FK_routine_exercises_circuit FOREIGN KEY (circuit_id) REFERENCES routine_circuits(id);
END
GO

-- Deleting a circuit looks for steps still in it. Filtered: almost every step is in none.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_routine_exercises_circuit' AND object_id = OBJECT_ID('routine_exercises'))
BEGIN
    CREATE INDEX IX_routine_exercises_circuit ON routine_exercises(circuit_id) WHERE circuit_id IS NOT NULL;
END
GO
