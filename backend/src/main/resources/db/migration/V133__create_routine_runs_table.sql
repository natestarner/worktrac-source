-- One time a person ran one of their routines (phase 1d of the timed and family routines plan).
--
-- Named by the DEVICE, not the server: starting a routine mints a client_key, every set logged in
-- the run carries it, and the server opens the run the first time it sees the key -- exactly the
-- way a workout is opened by its first set. Nothing waits on the network to start a routine, and
-- there is no new kind of offline write; finishing the run is one more ordinary queued write that
-- stamps ended_at.
--
-- routine_id is a SOFT reference, deliberately with no foreign key: a run is history and outlives
-- its routine (a deleted routine's runs still name it in History), and a cascade or SET NULL from
-- routines would be a second cascade path back to people, which SQL Server refuses. routine_name is
-- the routine's name when the run started, for the same reason: renaming or deleting the routine
-- later never rewrites what was done.
--
-- person_id is who started the run. In phase 1 a routine is one person's, so it is also everyone who
-- took part; from phase 2 (family routines) the people who took part are the people whose sets
-- carry the run (workout_sets.routine_run_id), so nothing here changes then.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_runs')
BEGIN
    CREATE TABLE routine_runs (
        id            BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        person_id     BIGINT NOT NULL,
        client_key    NVARCHAR(64) NOT NULL,
        routine_id    BIGINT NULL,
        routine_name  NVARCHAR(200) NOT NULL,
        started_at    DATETIME2 NOT NULL,
        ended_at      DATETIME2 NULL,
        created_at    DATETIME2 NOT NULL CONSTRAINT DF_routine_runs_created_at DEFAULT GETDATE(),
        CONSTRAINT FK_routine_runs_person FOREIGN KEY (person_id)
            REFERENCES people(id) ON DELETE CASCADE
    );
END

-- The device's key names one run, once, across the whole table -- the same backstop
-- UX_workout_sets_client_key gives a set, for two first sets of one run arriving at once.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_routine_runs_client_key' AND object_id = OBJECT_ID('routine_runs'))
BEGIN
    CREATE UNIQUE INDEX UX_routine_runs_client_key ON routine_runs(client_key);
END

-- The Routines list's "times done" and a routine's report both read one person's runs of one routine.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_routine_runs_person_id_routine_id' AND object_id = OBJECT_ID('routine_runs'))
BEGIN
    CREATE INDEX IX_routine_runs_person_id_routine_id
        ON routine_runs(person_id, routine_id)
        INCLUDE (started_at, ended_at, routine_name);
END
