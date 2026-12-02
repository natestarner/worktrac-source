-- Refresh tokens for AI connections, stored only as SHA-256 hashes.
--
-- Rotated on every use (OAuth 2.1 for public clients): using one stamps used_at and issues the
-- next. Presenting a used one again after the short reuse leeway means it was copied, and ends the
-- whole connection (AiOAuthService). One atomic UPDATE decides which presenter won, so two replicas
-- can never both accept the same token.
CREATE TABLE ai_refresh_tokens
(
    id             BIGINT IDENTITY (1,1) PRIMARY KEY,
    connection_id  BIGINT        NOT NULL,
    token_hash     VARBINARY(32) NOT NULL,
    created_at     DATETIME2     NOT NULL,
    -- 90 days after it was issued. Every use issues a fresh one, so only 90 idle days end it.
    expires_at     DATETIME2     NOT NULL,
    used_at        DATETIME2     NULL,
    CONSTRAINT UX_ai_refresh_tokens_hash UNIQUE (token_hash),
    CONSTRAINT FK_ai_refresh_tokens_connection FOREIGN KEY (connection_id)
        REFERENCES ai_connections (id) ON DELETE CASCADE
);

CREATE INDEX IX_ai_refresh_tokens_connection ON ai_refresh_tokens (connection_id);
