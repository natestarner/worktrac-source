-- The workouts of a program: which routine, in which week, in what order. The same routine may be in it
-- many times. Weeks count from 1, position from 0 within its week; there are no days or dates here, since
-- which days somebody trains is theirs (program_people).
--
-- The id lasts as long as the workout does, through reordering and moving to another week, because what
-- people have done names it (program_entries.program_workout_id), as sets name a routine's step.
--
-- routine_id is NO ACTION: SQL Server refuses a second cascading path from people (people -> routines and
-- people -> programs), and a routine that is in a program is not deleted under it (RoutineService#delete
-- says which program it is in).
--
-- source_workout_id: on a program added from a link, the workout it was copied from. No foreign key, like
-- routine_exercises.source_step_id.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'program_workouts')
BEGIN
    CREATE TABLE program_workouts (
        id                BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        program_id        BIGINT NOT NULL,
        week              INT    NOT NULL,
        position          INT    NOT NULL,
        routine_id        BIGINT NOT NULL,
        source_workout_id BIGINT NULL,
        CONSTRAINT FK_program_workouts_program FOREIGN KEY (program_id)
            REFERENCES programs(id) ON DELETE CASCADE,
        CONSTRAINT FK_program_workouts_routine FOREIGN KEY (routine_id)
            REFERENCES routines(id)
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_program_workouts_program' AND object_id = OBJECT_ID('program_workouts'))
BEGIN
    CREATE INDEX IX_program_workouts_program ON program_workouts(program_id, week, position);
END
GO

-- "Is this routine in a program?", asked before one is deleted, and by the foreign key itself.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_program_workouts_routine' AND object_id = OBJECT_ID('program_workouts'))
BEGIN
    CREATE INDEX IX_program_workouts_routine ON program_workouts(routine_id);
END
GO
