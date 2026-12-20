-- Which of a creator's routines Explore shows, and in what order (Duet loop 2). A routine appears in
-- Explore only while its row says shown AND it still has a share code AND it still belongs to the
-- creator's login: Explore cards open the routine's shared page, so Stop sharing also takes it out.
-- Deleting the routine deletes its row.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_gallery')
BEGIN
    CREATE TABLE routine_gallery (
        routine_id  BIGINT    NOT NULL CONSTRAINT PK_routine_gallery PRIMARY KEY,
        creator_id  BIGINT    NOT NULL,
        shown       BIT       NOT NULL CONSTRAINT DF_routine_gallery_shown DEFAULT 0,
        sort_order  INT       NOT NULL CONSTRAINT DF_routine_gallery_sort_order DEFAULT 0,
        updated_at  DATETIME2 NOT NULL CONSTRAINT DF_routine_gallery_updated_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_routine_gallery_routine FOREIGN KEY (routine_id)
            REFERENCES routines(id) ON DELETE CASCADE,
        CONSTRAINT FK_routine_gallery_creator FOREIGN KEY (creator_id)
            REFERENCES creators(id)
    );
    CREATE INDEX IX_routine_gallery_creator ON routine_gallery(creator_id, shown, sort_order);
END
GO
