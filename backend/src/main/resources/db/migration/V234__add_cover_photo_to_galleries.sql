-- The cover photo of a routine or program, null for none. A gallery row can hold one while shown is 0: a creator
-- can add the photo before Explore shows it, and a copy somebody added from a creator keeps the creator's photo
-- on a row of its own (creator_id is whose photo it is), which Explore never reads.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routine_gallery') AND name = 'cover_photo_id')
BEGIN
    ALTER TABLE routine_gallery ADD cover_photo_id UNIQUEIDENTIFIER NULL
        CONSTRAINT FK_routine_gallery_cover_photo REFERENCES creator_photos(id);
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('program_gallery') AND name = 'cover_photo_id')
BEGIN
    ALTER TABLE program_gallery ADD cover_photo_id UNIQUEIDENTIFIER NULL
        CONSTRAINT FK_program_gallery_cover_photo REFERENCES creator_photos(id);
END
GO
