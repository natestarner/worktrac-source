-- One row per login, per UTC day, per platform it was used on: "this login used Huddle on the web
-- on 2026-11-30". Written by LoginActivityRecorder at most once per (login, day, platform), from
-- the first authenticated request of that day. Read only by the admin portal, for "last seen",
-- "days active in the last 30" and the iOS/web split. See docs/architecture/admin-portal.md.
--
-- Deliberately a DAY, not a request log: it records that a login was used, never which screens or
-- what was done. The privacy policy's "Operational records: timestamps" is what covers it, and a
-- finer grain would be product analytics the policy does not list.
--
-- client_build is the X-Huddle-Client value of that day's first request ("ios/1.5.0+46",
-- "web/2026-11-28T01:00"), the same string the privacy policy already says is sent "so we know which
-- versions are still in use".
--
-- ON DELETE CASCADE for the same reason as user_identities (V103): a pure child of the login that
-- nothing references, so every path that removes a user (account deletion, the member reap,
-- test-data cleanup's bulk delete) takes its activity with it without having to know it exists.
-- Pruned after 400 days by UsageDataRetention.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'login_activity_days')
BEGIN
    CREATE TABLE login_activity_days (
        user_id        BIGINT NOT NULL,
        activity_date  DATE NOT NULL,
        platform       NVARCHAR(10) NOT NULL,
        client_build   NVARCHAR(40) NULL,
        CONSTRAINT PK_login_activity_days PRIMARY KEY (user_id, activity_date, platform),
        CONSTRAINT FK_login_activity_days_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT CK_login_activity_days_platform CHECK (platform IN ('IOS', 'ANDROID', 'WEB', 'OTHER'))
    );
END

-- The admin portal's "active in the last N days" reads by date across every login; the PK serves
-- per-login reads.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_login_activity_days_date')
BEGIN
    CREATE INDEX IX_login_activity_days_date ON login_activity_days(activity_date) INCLUDE (platform);
END
