-- The admin portal's Errors tab: one row per server-side failure a request was answered with.
-- Written by ServerErrorRecorder from GlobalExceptionHandler's 5xx handlers -- a database error
-- (503), the "service unavailable" refusals (503), and the unhandled-exception catch-all (500).
-- See docs/architecture/admin-portal.md.
--
-- Deliberately small: no stack trace (that stays in the container log, found by correlation_id),
-- the route with ids replaced by {id} and never a query string (reset links carry codes there),
-- and a message cut to 1,000 characters. The privacy policy's "error diagnostics" covers it.
--
-- user_id has no foreign key on purpose: an error must still be recordable for a login being
-- deleted in the same moment, and the row is gone after 30 days anyway (UsageDataRetention).
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'server_errors')
BEGIN
    CREATE TABLE server_errors (
        id               BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        occurred_at      DATETIME2 NOT NULL,
        kind             NVARCHAR(20) NOT NULL,
        status           INT NOT NULL,
        method           NVARCHAR(10) NULL,
        route            NVARCHAR(200) NULL,
        exception_class  NVARCHAR(200) NULL,
        message          NVARCHAR(1000) NULL,
        correlation_id   NVARCHAR(64) NULL,
        user_id          BIGINT NULL,
        client_build     NVARCHAR(40) NULL,
        CONSTRAINT CK_server_errors_kind CHECK (kind IN ('DATABASE', 'SERVER', 'UNAVAILABLE'))
    );
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_server_errors_occurred_at')
BEGIN
    CREATE INDEX IX_server_errors_occurred_at ON server_errors(occurred_at);
END
