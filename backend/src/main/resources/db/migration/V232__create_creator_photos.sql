-- A creator's uploaded photos: today the cover pictures of Huddle's own programs and routines. The picture
-- itself is in photo storage (app.photos), as two files named by this id; nothing here is the picture.
--
-- id: random, because it is the file's public address and must not be guessable from another one.
-- width, height: the large file's, whole and uncropped. How it is framed is creator_photo_framings (V233).
--
-- A row never changes. A new framing of the same picture is a new row with its own files, so somebody who has
-- added the routine keeps what they have until they take the update.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'creator_photos')
BEGIN
    CREATE TABLE creator_photos (
        id          UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_creator_photos PRIMARY KEY,
        creator_id  BIGINT    NOT NULL,
        width       INT       NOT NULL,
        height      INT       NOT NULL,
        uploaded_at DATETIME2 NOT NULL CONSTRAINT DF_creator_photos_uploaded_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_creator_photos_creator FOREIGN KEY (creator_id) REFERENCES creators(id),
        CONSTRAINT CK_creator_photos_size CHECK (width > 0 AND height > 0)
    );
END
GO
