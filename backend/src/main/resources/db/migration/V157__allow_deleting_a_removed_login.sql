-- A removed login can be deleted (Duet loop 3, P3; approved by Nate, Dec 21).
--
-- When the last household removes a login and no invitation is waiting for its address, the login
-- (the users row: email, password, Apple / Google links, AI connections, sessions) is deleted. The
-- person and every workout stay with the household. Four things pointed at the users row in a way
-- that blocked that delete; this one migration loosens exactly those four, and nothing else.
--
-- 1-2. Rows that are the HOUSEHOLD's and must outlive the login, but name it in a NOT NULL column:
--      a Contact Us message it sent (V51) and an import it ran (V53). Both are mapped as a
--      @ManyToOne on the entity, so the id must be a real user or NULL; the delete sets NULL first
--      (LoginDeletionService). The message and the import, with its undo, stay.
--
--      NOT NULL -> NULL is permitted with the indexes and foreign keys in place: SQL Server blocks
--      ALTER COLUMN on such a column only when the type or length changes (V65's precedent).
--
-- 3-4. The creator stamp on exercises and tags (V67/V68). It must NOT become NULL: in a private Pro
--      practice an unstamped row is shown to EVERY client (ExerciseRepository#findVisibleToMember,
--      V67's "nobody claims it" rule), so nulling a deleted client's stamp would put their own
--      "Rehab -- post-op shoulder" in every other client's picker. The stamp keeps the old id
--      instead, and the database stops checking it. Every reader only COMPARES the stamp with the
--      signed-in login's id (rename / delete rights, "Added by", the private filter); none loads the
--      user, and the name already comes from a membership, which a deleted login has none of.
--      User ids are IDENTITY values and are never reused, so a kept id cannot come to name
--      somebody new. Exercise and Tag map the stamp as a plain Long, so no entity changes.
--      The V68 indexes on the stamp stay: "did THIS login create this row" still uses them.
--
-- This also fixes a failure that predates it: deleting a household reaps its member logins, and a
-- login once removed from ANOTHER household where it made exercises, imported data or wrote to
-- support failed the delete (a 503 from an irreversible action).

IF EXISTS (SELECT 1 FROM sys.columns
            WHERE object_id = OBJECT_ID('contact_messages') AND name = 'user_id' AND is_nullable = 0)
BEGIN
    ALTER TABLE contact_messages ALTER COLUMN user_id BIGINT NULL;
END

IF EXISTS (SELECT 1 FROM sys.columns
            WHERE object_id = OBJECT_ID('import_batches') AND name = 'created_by_user_id' AND is_nullable = 0)
BEGIN
    ALTER TABLE import_batches ALTER COLUMN created_by_user_id BIGINT NULL;
END

IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_exercises_created_by_user')
BEGIN
    ALTER TABLE exercises DROP CONSTRAINT FK_exercises_created_by_user;
END

IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_tags_created_by_user')
BEGIN
    ALTER TABLE tags DROP CONSTRAINT FK_tags_created_by_user;
END
