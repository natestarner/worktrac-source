-- How many AI tool calls each connection made each day (UTC), and how many were refused.
--
-- Shared across replicas on purpose: each replica counts in memory and ADDS its counts here about
-- once a minute (AiUsageMeter). The household's daily limit and the numbers in Settings both read
-- the sum, so they hold however many replicas are running. The per-minute limit stays per replica,
-- like every other CPU-protecting limit (docs/architecture/scaling.md).
--
-- Counts only -- no question text and no data. That is the privacy promise.
CREATE TABLE ai_usage_daily
(
    connection_id  BIGINT NOT NULL,
    account_id     BIGINT NOT NULL,
    usage_date     DATE   NOT NULL,
    calls          INT    NOT NULL,
    refused        INT    NOT NULL,
    CONSTRAINT PK_ai_usage_daily PRIMARY KEY (connection_id, usage_date),
    CONSTRAINT FK_ai_usage_daily_connection FOREIGN KEY (connection_id)
        REFERENCES ai_connections (id) ON DELETE CASCADE
);

CREATE INDEX IX_ai_usage_daily_account ON ai_usage_daily (account_id, usage_date);
