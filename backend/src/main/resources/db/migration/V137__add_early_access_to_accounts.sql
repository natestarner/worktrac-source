-- Early access: unreleased features switched on for one household at a time, production included,
-- so Nate tries each phase of the timed and family routines plan on his own household before anyone
-- else sees it (the plan's "Keeping new work away from what already works", 2026-12-04).
--
-- A list of feature keys ("family_routines"), comma-separated, or NULL for none -- which is every
-- household today and the default. Set from the admin portal (PUT /api/admin/accounts/{id}/early-access/{feature}).
-- Releasing a feature is a code change (EarlyAccessFeature.released), which turns it on for every
-- household at once and leaves this column alone.
--
-- On the accounts row rather than a table of its own, deliberately: every path that tells the app
-- about its household (AccountDto, from /me, sign-in and the account endpoints) already loads this
-- row, so the switches ride along in the auth snapshot and survive a cold offline boot with no
-- extra query. The list is a handful of keys at most, and only the admin portal writes it.
IF NOT EXISTS (SELECT 1 FROM sys.columns
                WHERE object_id = OBJECT_ID('accounts') AND name = 'early_access')
BEGIN
    ALTER TABLE accounts ADD early_access NVARCHAR(200) NULL;
END
