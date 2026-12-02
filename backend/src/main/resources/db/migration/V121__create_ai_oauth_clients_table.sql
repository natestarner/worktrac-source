-- AI apps (Claude, ChatGPT, Claude Code) that registered to connect to Huddle over OAuth.
--
-- v1 lets only Claude and ChatGPT connect (docs/architecture/ai-connector.md). They register
-- themselves through OAuth dynamic client registration (RFC 7591), and AiClientRegistry refuses
-- any registration whose callback is not one of theirs (or, for Claude Code, a loopback address on
-- the person's own computer). So a row here never points a sign-in at a stranger's website.
--
-- Claude registers a NEW client on every fresh connection, so rows pile up. AiConnectCleanup
-- deletes a client nobody connected through within a day; a client with a connection stays.
CREATE TABLE ai_oauth_clients
(
    id            BIGINT IDENTITY (1,1) PRIMARY KEY,
    -- Random and public (an OAuth public client has no secret). What the AI app sends as client_id.
    client_id     NVARCHAR(64)   NOT NULL,
    -- Self-declared by the app at registration. The consent page shows it only beside the callback
    -- domain, which is what actually identifies the app.
    client_name   NVARCHAR(100)  NOT NULL,
    -- JSON array of exact callback URLs (loopback ones match on any port, RFC 8252).
    redirect_uris NVARCHAR(2000) NOT NULL,
    created_at    DATETIME2      NOT NULL,
    CONSTRAINT UX_ai_oauth_clients_client_id UNIQUE (client_id)
);

CREATE INDEX IX_ai_oauth_clients_created_at ON ai_oauth_clients (created_at);
