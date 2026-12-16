-- Following along on your own phone (phase 6 of the timed and family routines plan).
--
-- A family routine is played on ONE phone, the starter's. Anyone else in the group can follow it on
-- their own phone: the player there shows the starter's clock, step and pauses. The starter's phone
-- publishes the run as it changes (PUT /api/routine-groups/{key}); every other phone reads it every
-- couple of seconds while it follows (POST .../check-in), which is also how the starter's phone learns
-- who is following and where they are.
--
-- routine_groups: one row per group (the group key the starter's phone minted at Start, V141). `state`
-- is the starter's run as JSON, opaque to the server beyond its version and status; it carries the
-- step log (each step's time and whether it was skipped), so a phone that joined late or dropped out
-- rebuilds exact step times for its own review. Rows are transient: a group older than two days is
-- deleted when its household starts another (RoutineGroupService), and the account's deletion
-- cascades.
--
-- routine_group_members: one row per person the group knows about -- invited at Start, joined by a
-- link or the Join button, or both. The unique (group, person) is what makes an invite go out at most
-- once per person per run. person_id and user_id are soft references (no FK): people already reach
-- routines by cascading paths, and a removed person or login must simply leave a row naming nobody.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_groups')
BEGIN
    CREATE TABLE routine_groups (
        id              BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_routine_groups PRIMARY KEY,
        account_id      BIGINT         NOT NULL,
        group_key       NVARCHAR(64)   NOT NULL,
        routine_id      BIGINT         NULL,
        routine_name    NVARCHAR(200)  NOT NULL,
        starter_user_id BIGINT         NOT NULL,
        starter_name    NVARCHAR(100)  NULL,
        state           NVARCHAR(MAX)  NOT NULL,
        state_version   BIGINT         NOT NULL,
        status          NVARCHAR(16)   NOT NULL,
        started_at      DATETIME2      NOT NULL,
        updated_at      DATETIME2      NOT NULL,
        starter_seen_at DATETIME2      NOT NULL,
        ended_at        DATETIME2      NULL,
        created_at      DATETIME2      NOT NULL CONSTRAINT DF_routine_groups_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_routine_groups_account FOREIGN KEY (account_id)
            REFERENCES accounts(id) ON DELETE CASCADE,
        CONSTRAINT UQ_routine_groups_account_key UNIQUE (account_id, group_key)
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'routine_group_members')
BEGIN
    CREATE TABLE routine_group_members (
        id             BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_routine_group_members PRIMARY KEY,
        group_id       BIGINT        NOT NULL,
        person_id      BIGINT        NOT NULL,
        user_id        BIGINT        NULL,
        invited_at     DATETIME2     NULL,
        invite_channel NVARCHAR(16)  NULL,
        joined_at      DATETIME2     NULL,
        last_seen_at   DATETIME2     NULL,
        seg            INT           NULL,
        follow_state   NVARCHAR(16)  NULL,
        left_at        DATETIME2     NULL,
        CONSTRAINT FK_routine_group_members_group FOREIGN KEY (group_id)
            REFERENCES routine_groups(id) ON DELETE CASCADE,
        CONSTRAINT UQ_routine_group_members_group_person UNIQUE (group_id, person_id)
    );
END
GO
