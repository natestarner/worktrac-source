-- Family routines (phase 2a of the timed and family routines plan): the Family switch, and who made
-- the routine.
--
-- is_family: the routine is shared with the whole household. It shows on everyone's Routines tab, in
-- a Family group at the top. Off by default, so every existing routine stays exactly what it is: one
-- person's, as today. Family is a property of the ROUTINE, not of a kind of routine, so timed
-- routines (phase 3) and any later kind get it without anything new here.
--
-- created_by_user_id: the LOGIN that made it, the same axis as exercises.created_by_user_id (V67)
-- and routines.assigned_by_user_id (V77). A family routine is shared the way a household's own
-- exercises are, so its list, order and (later) times are changed under the same rule: its creator,
-- the owner and Trusted logins (AccountAccess.mayEditSharedResource). Everyone else changes only
-- their own targets (routine_step_targets, V139). Set once, when the routine is made, and never
-- transferred.
--
-- The backfill names the login that can best be said to have made each existing routine: whoever
-- assigned it, else the login of the person it belongs to. A routine on a person with no login of
-- their own (a child on the parent's phone) stays NULL, which fails closed for members and leaves it
-- with the owner and Trusted logins, exactly as a NULL-stamped exercise does. The routines table is
-- small (a few per person), so this is one quick UPDATE.
--
-- ⚠️ NO ACTION, not SET NULL: routines already has FK_routines_assigned_by to users ON DELETE SET
-- NULL, and SQL Server refuses a second cascading path from one table to another. A login can only
-- be deleted once its last membership is gone (AccountDeletionService, TestDataCleanupService), and
-- both clear this stamp first, as they clear membership_invites.invited_by.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routines') AND name = 'is_family')
BEGIN
    ALTER TABLE routines ADD is_family BIT NOT NULL CONSTRAINT DF_routines_is_family DEFAULT 0;
END

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routines') AND name = 'created_by_user_id')
BEGIN
    ALTER TABLE routines ADD created_by_user_id BIGINT NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_routines_created_by')
BEGIN
    ALTER TABLE routines
        ADD CONSTRAINT FK_routines_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id);
END
GO

UPDATE r
SET created_by_user_id = COALESCE(r.assigned_by_user_id, m.user_id)
FROM routines r
LEFT JOIN account_memberships m ON m.person_id = r.person_id
WHERE r.created_by_user_id IS NULL;
GO

-- Clearing the stamp before a login is deleted looks rows up by it. Filtered: almost every routine's
-- creator is a login that will never be deleted while the routine exists.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_routines_created_by' AND object_id = OBJECT_ID('routines'))
BEGIN
    CREATE INDEX IX_routines_created_by
        ON routines (created_by_user_id)
        WHERE created_by_user_id IS NOT NULL;
END
GO
