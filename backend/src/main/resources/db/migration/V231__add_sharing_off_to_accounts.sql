-- Switches a household's sharing off, from the admin portal, when what it shares has to stop: its links, its place in
-- Explore and the updates its routines and programs offer all go, and it can't share again. Copies people already have
-- stay theirs. Off for nobody.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('accounts') AND name = 'sharing_off')
BEGIN
    ALTER TABLE accounts ADD sharing_off BIT NOT NULL CONSTRAINT DF_accounts_sharing_off DEFAULT 0;
END
GO
