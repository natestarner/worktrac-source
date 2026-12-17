-- Changing the email a login signs in with (EmailChangeService).
--
-- One row per request. A request is PENDING until the 6-digit code sent to the NEW address is
-- entered, and only then does users.email change (CONFIRMED). A newer request CANCELS the older one,
-- so a login has at most one PENDING row (the filtered unique index).
--
-- A CONFIRMED row also carries the "This wasn't me" link mailed to the OLD address: a BCrypt'd
-- token, live for 7 days, that puts the old address back, sets a new password and signs every other
-- device out (SECURED). The raw code and the raw token exist only on the outbox events that mail
-- them, never in a column.
--
-- Per LOGIN: deleting the login deletes its rows. Aged out 30 days after created_at
-- (UsageDataRetention); the audit trail is registration_events.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'email_changes')
BEGIN
    CREATE TABLE email_changes (
        id                   BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_email_changes PRIMARY KEY,
        user_id              BIGINT         NOT NULL,
        old_email            NVARCHAR(255)  NOT NULL,
        new_email            NVARCHAR(255)  NOT NULL,
        status               NVARCHAR(20)   NOT NULL,
        code_hash            NVARCHAR(255)  NULL,
        code_expires_at      DATETIME2      NULL,
        attempt_count        INT            NOT NULL CONSTRAINT DF_email_changes_attempt_count DEFAULT 0,
        last_sent_at         DATETIME2      NULL,
        resend_count         INT            NOT NULL CONSTRAINT DF_email_changes_resend_count DEFAULT 0,
        confirmed_at         DATETIME2      NULL,
        secure_token_hash    NVARCHAR(255)  NULL,
        secure_expires_at    DATETIME2      NULL,
        secure_attempt_count INT            NOT NULL CONSTRAINT DF_email_changes_secure_attempt_count DEFAULT 0,
        secured_at           DATETIME2      NULL,
        created_at           DATETIME2      NOT NULL CONSTRAINT DF_email_changes_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_email_changes_user FOREIGN KEY (user_id)
            REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT CK_email_changes_status
            CHECK (status IN ('PENDING', 'CONFIRMED', 'CANCELLED', 'SECURED'))
    );
    CREATE INDEX IX_email_changes_user ON email_changes(user_id);
    CREATE UNIQUE INDEX UX_email_changes_one_pending ON email_changes(user_id) WHERE status = 'PENDING';
END
GO
