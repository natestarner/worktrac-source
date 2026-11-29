-- A drawn thumbnail for a LIBRARY exercise, shown beside it in exercise search. The row holds a KEY,
-- never a URL or a file: the client builds the only path it uses, /exercise-images/<key>.webp, from
-- files shipped inside the app bundle (frontend/public/exercise-images/): the App Store app has them
-- on the device, and the web app caches each as it is shown. Same shape as exercise_videos (V94): an
-- id, not a link, and the client validates it again.
--
-- A table of its own rather than a column on exercises, on purpose: seeding a column would UPDATE
-- every library row, which moves each one's row_version, and History's fingerprint includes the
-- row_version of every exercise a month names -- so every device would re-download its whole
-- History once for a change History never shows (backend-core.md, "History is synced a month at a
-- time").
--
-- Library rows only, arriving by migration like the library itself; nothing in the API writes the
-- table. A household's own exercise has no row and shows a placeholder. At most one image per
-- exercise; the key itself is not unique, since two exercises may one day share a drawing.
-- ON DELETE CASCADE for the same reason as exercise_muscles (V92).
--
-- The CHECK is binary-collated so it admits exactly a-z, 0-9 and '-': the database's default
-- collation is case-insensitive, under which [^a-z0-9-] would let capitals through.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'exercise_images')
BEGIN
    CREATE TABLE exercise_images (
        exercise_id BIGINT        NOT NULL CONSTRAINT PK_exercise_images PRIMARY KEY,
        image_key   NVARCHAR(100) NOT NULL,
        CONSTRAINT FK_exercise_images_exercise FOREIGN KEY (exercise_id)
            REFERENCES exercises(id) ON DELETE CASCADE,
        CONSTRAINT CK_exercise_images_image_key CHECK (
            LEN(image_key) > 0
            AND image_key COLLATE Latin1_General_BIN NOT LIKE '%[^a-z0-9-]%'
        )
    );
END
