-- Where Huddle can send a push to a login (phase 6: the invitation to follow a family routine).
--
-- One row per device token the App Store app registered (PUT /api/push-devices). A token belongs to
-- the login signed in on that device when it registered; signing another login in on the same device
-- moves the token to it (the unique token). A login with no row gets an email instead. A token APNs
-- reports as no longer valid is deleted when a send finds out (ApnsPushSender).
--
-- Per LOGIN, not per household: a login in two households is one person with one phone. Deleting the
-- login deletes its tokens.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'push_devices')
BEGIN
    CREATE TABLE push_devices (
        id           BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_push_devices PRIMARY KEY,
        user_id      BIGINT         NOT NULL,
        token        NVARCHAR(200)  NOT NULL,
        platform     NVARCHAR(16)   NOT NULL,
        app_id       NVARCHAR(100)  NULL,
        created_at   DATETIME2      NOT NULL CONSTRAINT DF_push_devices_created_at DEFAULT SYSUTCDATETIME(),
        last_seen_at DATETIME2      NOT NULL CONSTRAINT DF_push_devices_last_seen_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_push_devices_user FOREIGN KEY (user_id)
            REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT UQ_push_devices_token UNIQUE (token)
    );
    CREATE INDEX IX_push_devices_user ON push_devices(user_id);
END
GO
