-- One AI app connected to one login in one household: what the "Connected AI apps" settings list
-- shows, and what every token the app holds points back to.
--
-- ⚠️ A token is never trusted on its own. Every /mcp call re-reads this row (revoked?) and
-- re-resolves the login's AccountAccess, so Disconnect, removing a login and a plan lapse take
-- effect on the next call on every replica. See AiCallerFilter.
CREATE TABLE ai_connections
(
    id              BIGINT IDENTITY (1,1) PRIMARY KEY,
    -- No cascade from accounts or users: AccountDeletionService deletes these rows explicitly,
    -- before the users it removes (the same pattern as the other household tables).
    account_id      BIGINT        NOT NULL,
    user_id         BIGINT        NOT NULL,
    client_id       NVARCHAR(64)  NOT NULL,
    -- Copied from the client at connect time, so Settings still names a connection after its
    -- registration row is cleaned up.
    client_name     NVARCHAR(100) NOT NULL,
    -- 'claude', 'chatgpt' or 'local' (a loopback callback: Claude Code and similar). Decides the
    -- name Settings shows ("Claude", "ChatGPT", "An app on your computer").
    client_kind     NVARCHAR(16)  NOT NULL,
    scope           NVARCHAR(200) NOT NULL,
    -- IANA zone from the browser at consent ("America/Chicago"). Dates in tool answers use it.
    time_zone       NVARCHAR(64)  NOT NULL,
    -- users.token_version when the person said yes. A password change bumps it, which ends the
    -- connection: refresh refuses once the versions differ.
    token_version   INT           NOT NULL,
    created_at      DATETIME2     NOT NULL,
    last_used_at    DATETIME2     NULL,
    revoked_at      DATETIME2     NULL,
    -- Why it ended: 'disconnected', 'token_reuse', 'signed_out', 'household_deleted'.
    revoked_reason  NVARCHAR(32)  NULL,
    CONSTRAINT FK_ai_connections_account FOREIGN KEY (account_id) REFERENCES accounts (id),
    CONSTRAINT FK_ai_connections_user FOREIGN KEY (user_id) REFERENCES users (id)
);

CREATE INDEX IX_ai_connections_account ON ai_connections (account_id, revoked_at);
CREATE INDEX IX_ai_connections_user ON ai_connections (user_id);
