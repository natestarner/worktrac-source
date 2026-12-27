-- plate_pairs: the plates a household owns, for the plate drawing in How-to (Nate, Dec 26, 2026). Null is a
-- full gym set. The format, and the only code that reads or writes it, is PlatePairs.java.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('accounts') AND name = 'plate_pairs')
BEGIN
    ALTER TABLE accounts ADD plate_pairs NVARCHAR(200) NULL;
END
