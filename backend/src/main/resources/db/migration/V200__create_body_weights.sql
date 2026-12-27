-- body_weights: what an adult weighs, on a page of its own (Nate, Dec 26, 2026). Not check_ins: a family member
-- with a sign-in and a connected AI app can read those, and must not read these (BodyWeightService).
-- One a day: saving a day again replaces it, so a write sent twice changes nothing.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'body_weights')
BEGIN
    CREATE TABLE body_weights
    (
        id         BIGINT IDENTITY (1,1) PRIMARY KEY,
        person_id  BIGINT        NOT NULL,
        -- The day on the person's own calendar, as their device had it.
        weighed_on DATE          NOT NULL,
        -- As entered, with its unit, like every other weight: never recomputed when the household's unit changes.
        weight     DECIMAL(6, 2) NOT NULL,
        unit       NVARCHAR(2)   NOT NULL CONSTRAINT CK_body_weights_unit CHECK (unit IN (N'lb', N'kg')),
        created_at DATETIME2     NOT NULL CONSTRAINT DF_body_weights_created DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_body_weights_person FOREIGN KEY (person_id) REFERENCES people (id) ON DELETE CASCADE,
        CONSTRAINT UQ_body_weights_person_day UNIQUE (person_id, weighed_on)
    );
END
