-- Sharing a routine by link, and what a copy made from a shared link remembers (Duet loop 2;
-- the hand-off's phases 2 and 3). Every column is new and empty or defaulted: every routine that
-- exists today stays exactly as it is.
--
-- share_code: the 10-character code in app.huddle.fitness/r/{code}, set by Share and cleared by
--   Stop sharing. Sharing again makes a NEW code, so a stopped link never comes back. Unique among
--   the routines that have one (the filtered index); null means not shared.
-- shared_at: when the current code was made.
-- version: goes up by one whenever the routine's own content changes (name, steps, step settings,
--   rounds), never for targets or list order. A copy compares it with source_version (loop 3).
-- source_routine_id, source_name, source_version: on a copy made with Add, which routine it came
--   from, the label it was added under ("Pat S.", "Huddle") and that routine's version then.
--   source_routine_id has NO foreign key on purpose: the source is usually in another household and
--   may be deleted, and a copy must outlive it (a missing source just means no updates).
-- update_dismissed_version: the source version whose update the person chose to keep theirs over
--   (loop 3's Keep mine).
-- edited_since_copy: whether the person has changed their copy since Add (loop 3 asks before
--   replacing it).
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('routines') AND name = 'share_code')
BEGIN
    ALTER TABLE routines ADD
        share_code               NVARCHAR(10)  NULL,
        shared_at                DATETIME2     NULL,
        version                  INT           NOT NULL CONSTRAINT DF_routines_version DEFAULT 1,
        source_routine_id        BIGINT        NULL,
        source_name              NVARCHAR(100) NULL,
        source_version           INT           NULL,
        update_dismissed_version INT           NULL,
        edited_since_copy        BIT           NOT NULL CONSTRAINT DF_routines_edited_since_copy DEFAULT 0;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('routines') AND name = 'UX_routines_share_code')
BEGIN
    CREATE UNIQUE INDEX UX_routines_share_code ON routines(share_code) WHERE share_code IS NOT NULL;
END
GO

-- "Already in your routines": a person's copies of one source, found without a scan.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('routines') AND name = 'IX_routines_person_source')
BEGIN
    CREATE INDEX IX_routines_person_source ON routines(person_id, source_routine_id) WHERE source_routine_id IS NOT NULL;
END
GO
