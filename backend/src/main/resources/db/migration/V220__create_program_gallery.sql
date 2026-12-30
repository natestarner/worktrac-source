-- Which of a creator's programs Explore shows, and in what order: routine_gallery (V156) for programs, by
-- the same rules. Shown only while the row says so AND the program still has a share code AND it still
-- belongs to the creator's login.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'program_gallery')
BEGIN
    CREATE TABLE program_gallery (
        program_id  BIGINT    NOT NULL CONSTRAINT PK_program_gallery PRIMARY KEY,
        creator_id  BIGINT    NOT NULL,
        shown       BIT       NOT NULL CONSTRAINT DF_program_gallery_shown DEFAULT 0,
        sort_order  INT       NOT NULL CONSTRAINT DF_program_gallery_sort_order DEFAULT 0,
        updated_at  DATETIME2 NOT NULL CONSTRAINT DF_program_gallery_updated_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_program_gallery_program FOREIGN KEY (program_id)
            REFERENCES programs(id) ON DELETE CASCADE,
        CONSTRAINT FK_program_gallery_creator FOREIGN KEY (creator_id)
            REFERENCES creators(id)
    );
    CREATE INDEX IX_program_gallery_creator ON program_gallery(creator_id, shown, sort_order);
END
GO
