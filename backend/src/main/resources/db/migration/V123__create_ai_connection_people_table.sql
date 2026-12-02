-- Which people's training one AI connection was allowed to read, as chosen on the consent page.
--
-- ⚠️ A row here is necessary, not sufficient. Every call also requires the connecting login to
-- still be able to LOG for that person (PersonService.mayWrite): the owner for anyone, a trusted
-- login for anyone but the owner, a member for themselves. So demoting a trusted login drops people
-- out on the next call without touching this table.
CREATE TABLE ai_connection_people
(
    connection_id BIGINT NOT NULL,
    person_id     BIGINT NOT NULL,
    CONSTRAINT PK_ai_connection_people PRIMARY KEY (connection_id, person_id),
    -- Both cascade: a grant means nothing without its connection or its person, and removing a
    -- person must never be blocked by an AI connection that once included them.
    CONSTRAINT FK_ai_connection_people_connection FOREIGN KEY (connection_id)
        REFERENCES ai_connections (id) ON DELETE CASCADE,
    CONSTRAINT FK_ai_connection_people_person FOREIGN KEY (person_id)
        REFERENCES people (id) ON DELETE CASCADE
);

CREATE INDEX IX_ai_connection_people_person ON ai_connection_people (person_id);
