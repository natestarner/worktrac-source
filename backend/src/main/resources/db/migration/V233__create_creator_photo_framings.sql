-- How a photo is framed in each place it shows: the point of it that is kept in view, and how far it is zoomed.
-- One row per photo and place. 'ALL' is the framing every place uses, and today the only one there is; a place
-- that needs its own later gets a row of its own beside it, with nothing uploaded again and no other column.
--
-- focus_x, focus_y: 0 to 1 across and down the whole photo. zoom: 1 is as small as still fills the shape.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'creator_photo_framings')
BEGIN
    CREATE TABLE creator_photo_framings (
        photo_id UNIQUEIDENTIFIER NOT NULL,
        place    NVARCHAR(20) NOT NULL,
        focus_x  FLOAT        NOT NULL,
        focus_y  FLOAT        NOT NULL,
        zoom     FLOAT        NOT NULL,
        CONSTRAINT PK_creator_photo_framings PRIMARY KEY (photo_id, place),
        CONSTRAINT FK_creator_photo_framings_photo FOREIGN KEY (photo_id)
            REFERENCES creator_photos(id) ON DELETE CASCADE,
        CONSTRAINT CK_creator_photo_framings_focus CHECK (focus_x BETWEEN 0 AND 1 AND focus_y BETWEEN 0 AND 1),
        CONSTRAINT CK_creator_photo_framings_zoom CHECK (zoom >= 1)
    );
END
GO
