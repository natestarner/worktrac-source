-- What a trainer has told this client, and whether the client wants to be told (approved by Nate
-- 2026-12-23). On the MEMBERSHIP, because a message goes to a login inside one practice: someone who
-- belongs to two has two trainers, and turning one off must not silence the other.
--
-- Additive, with defaults, so the version still running while this deploys is unaffected.

-- When they were last reminded to train. The roster shows it, and one reminder a day is counted from it.
IF COL_LENGTH('account_memberships', 'last_reminder_at') IS NULL
BEGIN
    ALTER TABLE account_memberships ADD last_reminder_at DATETIME2 NULL;
END

-- When they were last told about a new routine (at most once an hour).
IF COL_LENGTH('account_memberships', 'last_routine_notice_at') IS NULL
BEGIN
    ALTER TABLE account_memberships ADD last_routine_notice_at DATETIME2 NULL;
END

-- The client's own off switch, for both. Off is 1, so everyone starts able to be told.
IF COL_LENGTH('account_memberships', 'trainer_messages_off') IS NULL
BEGIN
    ALTER TABLE account_memberships ADD trainer_messages_off BIT NOT NULL
        CONSTRAINT DF_account_memberships_trainer_messages_off DEFAULT 0;
END
