-- routine_tags: the household's tags on a routine, the twin of person_exercise_tags (V30). They belong to the
-- routine, so everyone who sees it sees the same ones (Nate, Dec 27, 2026).
-- Both FKs cascade, as V30's do: deleting a routine, its person or a tag clears the links. Only one cascade path
-- reaches this table (tags -> accounts is NO ACTION), so SQL Server accepts it.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_tags')
BEGIN
    CREATE TABLE routine_tags
    (
        routine_id BIGINT NOT NULL,
        tag_id     BIGINT NOT NULL,
        CONSTRAINT PK_routine_tags PRIMARY KEY (routine_id, tag_id),
        CONSTRAINT FK_routine_tags_routine FOREIGN KEY (routine_id) REFERENCES routines (id) ON DELETE CASCADE,
        CONSTRAINT FK_routine_tags_tag FOREIGN KEY (tag_id) REFERENCES tags (id) ON DELETE CASCADE
    );
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_routine_tags_tag_id')
BEGIN
    CREATE INDEX IX_routine_tags_tag_id ON routine_tags (tag_id);
END
