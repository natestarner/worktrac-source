-- A third way weight applies to an exercise (V107): 'assisted', a machine whose number is HELP, the
-- counterweight that lifts part of the person. Less of it is the better set, it is never weight lifted,
-- and 0 is a set done with no help at all (SetMeasures.java, formulas.js).
--
-- Unlike the other two, records read this one: more help used to rank as a heavier lift.
-- V189 marks the library's two machines.
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_exercises_load_type')
BEGIN
    ALTER TABLE exercises DROP CONSTRAINT CK_exercises_load_type;
END;
GO

ALTER TABLE exercises WITH CHECK ADD CONSTRAINT CK_exercises_load_type
    CHECK (load_type IN ('external', 'bodyweight', 'assisted'));
