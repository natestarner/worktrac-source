-- Routine builder rounds and sections (the builder hand-off, Dec 2026): a routine can repeat its
-- workout steps, rest between those rounds, and hold a warm-up and a cool-down that play once.
--
-- routines.rounds                    how many times the workout (main) steps play. 1 is every routine
--                                    until now. 1 to 10, the builder's stepper.
-- routines.round_rest_seconds        the rest after each round but the last. NULL or 0 is none. Kept
--                                    when rounds goes back to 1, so turning rounds up again loses
--                                    nothing.
-- routines.round_rest_until_ready    1: wait for a tap between rounds instead of a timed rest.
-- routine_exercises.section          'warmup', 'main' or 'cooldown'. Every existing step is main. One
--                                    sort_order still runs over the whole routine; the server keeps
--                                    the sections in order (warm-up, main, cool-down) when it saves.
--
-- All additive with defaults that mean what every routine meant before. An older app build sends none
-- of these, and RoutineService keeps what the routine and its kept steps already have.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routines') AND name = 'rounds')
BEGIN
    ALTER TABLE routines ADD rounds INT NOT NULL CONSTRAINT DF_routines_rounds DEFAULT 1;
END

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routines') AND name = 'round_rest_seconds')
BEGIN
    ALTER TABLE routines ADD round_rest_seconds INT NULL;
END

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routines') AND name = 'round_rest_until_ready')
BEGIN
    ALTER TABLE routines ADD round_rest_until_ready BIT NOT NULL CONSTRAINT DF_routines_round_rest_until_ready DEFAULT 0;
END

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_exercises') AND name = 'section')
BEGIN
    ALTER TABLE routine_exercises ADD section NVARCHAR(10) NOT NULL CONSTRAINT DF_routine_exercises_section DEFAULT N'main';
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_routines_rounds')
BEGIN
    ALTER TABLE routines ADD CONSTRAINT CK_routines_rounds CHECK (rounds BETWEEN 1 AND 10);
END

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_routines_round_rest')
BEGIN
    ALTER TABLE routines
        ADD CONSTRAINT CK_routines_round_rest CHECK (round_rest_seconds IS NULL OR round_rest_seconds BETWEEN 0 AND 3599);
END

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_routine_exercises_section')
BEGIN
    ALTER TABLE routine_exercises
        ADD CONSTRAINT CK_routine_exercises_section CHECK (section IN (N'warmup', N'main', N'cooldown'));
END
GO
