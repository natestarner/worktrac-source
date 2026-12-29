-- routines.suggested_tag_off: someone took Huddle's suggested workout type off this routine. The suggestion itself
-- is worked out in the app and never stored, so every routine already has one. The default keeps the 2.4 server's
-- inserts, which don't name the column, working beside this one during a deploy.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routines') AND name = 'suggested_tag_off')
BEGIN
    ALTER TABLE routines ADD suggested_tag_off BIT NOT NULL
        CONSTRAINT DF_routines_suggested_tag_off DEFAULT 0;
END
