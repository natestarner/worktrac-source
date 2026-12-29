-- A routine done as part of a program remembers which program and which week it was (Dec 2026), so History can say
-- "Dumbbells at Home · Week 4" under its name, and Trends can compare from the program's first workout.
--
-- Written once, when the run opens, like its routine's name: a program renamed, changed or deleted since leaves
-- what History says alone. A soft reference for the same reason, as routine_id is. NULL is a routine done on its
-- own, and every run before this. program_week counts every time around: week 1 of the second is week 5 of 4.
--
-- Approved by Nate, 2026-12-29 ("Yes, build A in both", with its three columns). 235 is a working number, as V225
-- says of its own.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_runs') AND name = 'program_id')
BEGIN
    ALTER TABLE routine_runs ADD program_id BIGINT NULL, program_name NVARCHAR(200) NULL, program_week INT NULL;
END
GO
