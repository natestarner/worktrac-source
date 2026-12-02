-- An AI app's sign-in request, from the moment it sends someone to Huddle until it swaps the
-- one-time code for tokens.
--
-- ⚠️ Held in the DATABASE, never in a server session: the request starts on one replica, the web
-- app approves it on another, and the code is redeemed on a third (no sticky sessions --
-- docs/architecture/scaling.md).
--
-- Every secret here is stored as a SHA-256 hash: the request key the web app carries, and the
-- one-time code. A leaked row lets nobody finish anybody's sign-in.
CREATE TABLE ai_authorization_requests
(
    id                 BIGINT IDENTITY (1,1) PRIMARY KEY,
    request_key_hash   VARBINARY(32)  NOT NULL,
    client_id          NVARCHAR(64)   NOT NULL,
    redirect_uri       NVARCHAR(500)  NOT NULL,
    state              NVARCHAR(1000) NULL,
    code_challenge     NVARCHAR(128)  NOT NULL,
    scope              NVARCHAR(200)  NOT NULL,
    created_at         DATETIME2      NOT NULL,
    -- 10 minutes to sign in and choose.
    expires_at         DATETIME2      NOT NULL,
    -- Set when the request is approved or denied, so the web app cannot act on it twice.
    decided_at         DATETIME2      NULL,
    -- Set when the person approves.
    connection_id      BIGINT         NULL,
    code_hash          VARBINARY(32)  NULL,
    -- 60 seconds, single use (OAuth 2.1).
    code_expires_at    DATETIME2      NULL,
    code_used_at       DATETIME2      NULL,
    CONSTRAINT UX_ai_authorization_requests_key UNIQUE (request_key_hash),
    CONSTRAINT FK_ai_authorization_requests_connection FOREIGN KEY (connection_id)
        REFERENCES ai_connections (id) ON DELETE CASCADE
);

-- Filtered: most rows never get a code (abandoned sign-ins), and NULLs collide in a plain UNIQUE
-- index on SQL Server.
CREATE UNIQUE INDEX UX_ai_authorization_requests_code ON ai_authorization_requests (code_hash)
    WHERE code_hash IS NOT NULL;
CREATE INDEX IX_ai_authorization_requests_created_at ON ai_authorization_requests (created_at);
