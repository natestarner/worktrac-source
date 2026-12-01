-- Anonymous page counts for the admin portal: how many times each page of the marketing site and
-- the web app was opened on each UTC day, and (marketing only) which other site linked there.
-- Written by PageViewCounter from POST /public/page-views. See docs/architecture/admin-portal.md.
--
-- A COUNT, never a visit log: no account, login, IP address, cookie or device id is stored or
-- could be joined to it -- the IP is used only in memory, for the rate limit, and never written.
-- That is what Nate chose (2026-11-30) over per-account page tracking, which the privacy policy
-- does not cover and which would include children's sign-ins. The App Store app sends nothing.
--
-- page is one of a fixed allowlist (PagePaths), so the table cannot be filled with arbitrary keys;
-- referrer_host is '' when there was none, so it can sit in the primary key.
-- Pruned after 400 days by UsageDataRetention.
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'page_view_days')
BEGIN
    CREATE TABLE page_view_days (
        view_date      DATE NOT NULL,
        source         NVARCHAR(10) NOT NULL,
        page           NVARCHAR(60) NOT NULL,
        referrer_host  NVARCHAR(100) NOT NULL CONSTRAINT DF_page_view_days_referrer DEFAULT '',
        views          INT NOT NULL,
        CONSTRAINT PK_page_view_days PRIMARY KEY (view_date, source, page, referrer_host),
        CONSTRAINT CK_page_view_days_source CHECK (source IN ('MARKETING', 'APP'))
    );
END
