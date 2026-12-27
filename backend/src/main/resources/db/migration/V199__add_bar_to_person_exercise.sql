-- The bar one person uses for one exercise, for the plate drawing in How-to (Nate, Dec 26, 2026).
-- show_plates null means the app decides from the exercise (a barbell shows its plates); bar_weight null
-- means the usual bar for it. On a machine loaded with plates, bar_weight is what it weighs empty.
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('person_exercise') AND name = 'show_plates')
BEGIN
    ALTER TABLE person_exercise ADD
        show_plates BIT NULL,
        bar_weight DECIMAL(6,2) NULL,
        bar_unit NVARCHAR(2) NULL;
END
