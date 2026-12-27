-- suggest_weights: whether Log offers a little more once somebody has hit their target (Nate, Dec 26, 2026).
-- Null until someone chooses: then it is on, except for a trainer's clients, whose trainer turns it on
-- (PersonService#suggestsWeights decides, so nothing here has to follow a change of plan).
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('people') AND name = 'suggest_weights')
BEGIN
    ALTER TABLE people ADD suggest_weights BIT NULL;
END
