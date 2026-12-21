-- Who Explore shows routines from (Duet loop 2). One row per creator; today only Huddle's own.
--
-- creator_key: a short stable name ('huddle') that also names the bundled cover photo,
--   public/gallery/{creator_key}.webp. A missing file shows a plain Huddle-colour cover.
-- display_name: what cards and copies say ("From Huddle").
-- login_user_id: the login whose routines can appear in Explore -- the per-environment "Huddle
--   login" setting, set by an admin on the admin portal's Explore page. No default: null means
--   Explore shows nothing and stays hidden. Deleting that login clears it (SET NULL), which hides
--   Explore again rather than failing.
-- photo_focus: the CSS object-position the cover is cropped around ('50% 30%'), so a face stays in
--   frame at every width.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'creators')
BEGIN
    CREATE TABLE creators (
        id            BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_creators PRIMARY KEY,
        creator_key   NVARCHAR(40)  NOT NULL,
        display_name  NVARCHAR(100) NOT NULL,
        login_user_id BIGINT        NULL,
        photo_focus   NVARCHAR(20)  NOT NULL CONSTRAINT DF_creators_photo_focus DEFAULT '50% 50%',
        created_at    DATETIME2     NOT NULL CONSTRAINT DF_creators_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_creators_login_user FOREIGN KEY (login_user_id)
            REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE UNIQUE INDEX UX_creators_key ON creators(creator_key);
END
GO

-- Huddle's own row, with no login: Explore stays hidden in every environment until an admin names it.
IF NOT EXISTS (SELECT 1 FROM creators WHERE creator_key = 'huddle')
BEGIN
    INSERT INTO creators (creator_key, display_name) VALUES ('huddle', 'Huddle');
END
GO
