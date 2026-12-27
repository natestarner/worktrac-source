-- body_weight_consents: a person whose body weight is turned on, with who said they are an adult, and when (Nate,
-- Dec 26, 2026: adults only to start). No row, no body weight: nothing about it shows and nothing is saved.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'body_weight_consents')
BEGIN
    CREATE TABLE body_weight_consents
    (
        person_id            BIGINT    NOT NULL PRIMARY KEY,
        -- Null once that login is gone: the person's weights stay theirs.
        confirmed_by_user_id BIGINT    NULL,
        confirmed_at         DATETIME2 NOT NULL,
        CONSTRAINT FK_body_weight_consents_person FOREIGN KEY (person_id) REFERENCES people (id) ON DELETE CASCADE,
        CONSTRAINT FK_body_weight_consents_user FOREIGN KEY (confirmed_by_user_id) REFERENCES users (id) ON DELETE SET NULL
    );
END
