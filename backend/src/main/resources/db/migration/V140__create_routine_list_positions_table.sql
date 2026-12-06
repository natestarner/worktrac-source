-- Where a family routine somebody else made sits in YOUR Routines list (phase 2a, Nate, Dec 6:
-- "denote the family routines in that list ... but also have the ability to reorder them however
-- they would like"). The Family group above everyone's own routines is gone: one list, each person
-- arranging it their own way.
--
-- A routine in its own person's list keeps its position on the routine (routines.sort_order, V61).
-- A family routine is ONE row shared by the household, so that column can hold only its own
-- person's position. Everyone else's position for it lives here: one row per person per family
-- routine. A routine's place in a person's list is therefore never in two homes -- sort_order when
-- it is theirs, this row when it is somebody else's.
--
-- Written when a routine becomes Family (at the top of each other person's list, like a new
-- routine) and whenever the person arranges their list. A row missing (somebody added to the
-- household after the routine was shared) sorts the routine at the top until they arrange it.
-- Turning Family off deletes the routine's rows; deleting the routine cascades.
--
-- ⚠️ person_id is a SOFT reference, with no foreign key, for the reason V139 gives for
-- routine_step_targets: a cascade from people would be a second path from people to this table
-- (people -> routines -> here), which SQL Server refuses, and a NO ACTION key would make removing a
-- person fail. PersonService.remove deletes the person's rows itself. Every query filters by person.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_list_positions')
BEGIN
    CREATE TABLE routine_list_positions (
        id          BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        person_id   BIGINT NOT NULL,
        routine_id  BIGINT NOT NULL,
        sort_order  INT NOT NULL,
        CONSTRAINT FK_routine_list_positions_routine FOREIGN KEY (routine_id)
            REFERENCES routines(id) ON DELETE CASCADE
    );
END
GO

-- One position per person per routine. Keyed on the person first: the Routines list reads one
-- person's rows in one statement.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_routine_list_positions_person_routine' AND object_id = OBJECT_ID('routine_list_positions'))
BEGIN
    CREATE UNIQUE INDEX UX_routine_list_positions_person_routine
        ON routine_list_positions(person_id, routine_id)
        INCLUDE (sort_order);
END

-- Turning Family off and the cascade from routines find a routine's rows.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_routine_list_positions_routine' AND object_id = OBJECT_ID('routine_list_positions'))
BEGIN
    CREATE INDEX IX_routine_list_positions_routine
        ON routine_list_positions(routine_id);
END
GO
