-- finished_at: when someone who carried a family routine on by themselves ("Continue on your own",
-- after the starter's phone went quiet) reached its end. Their phone checks in as 'left' then, as it
-- always has, and says it finished beside that, so the starter's phone can say "Finished on their
-- own" instead of "Left at step 3" (Duet, Dec 16).
--
-- A column beside follow_state rather than a new follow_state value, on purpose: 'left' still means
-- "not following any more" to every reader, so a phone on an older build reads such a member exactly
-- as before, and a server on an older build ignores the extra field and stores 'left'. Null on every
-- member before this, and whenever the person left before the end or never left.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_group_members') AND name = 'finished_at')
BEGIN
    ALTER TABLE routine_group_members ADD finished_at DATETIME2 NULL;
END
GO
