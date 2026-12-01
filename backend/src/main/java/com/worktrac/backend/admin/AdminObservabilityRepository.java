package com.worktrac.backend.admin;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;

/**
 * Reads for the admin portal's Errors and Pages tabs: {@code server_errors} (V113) and
 * {@code page_view_days} (V114). Both tables are small by construction -- errors are capped per
 * minute and kept 30 days, page counts are one row per page per referrer per day -- so plain
 * grouped reads are enough.
 */
@Repository
public class AdminObservabilityRepository {

    private final JdbcTemplate jdbc;

    public AdminObservabilityRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ---- errors -----------------------------------------------------------------------------

    public long errorsSince(Instant since) {
        Long count = jdbc.queryForObject("SELECT COUNT(*) FROM server_errors WHERE occurred_at >= ?",
                Long.class, utc(since));
        return count == null ? 0 : count;
    }

    /** One row per kind + endpoint + exception, newest first, with its latest message. */
    public List<AdminErrorsDto.Group> errorGroups(Instant dayAgo, Instant weekAgo) {
        return jdbc.query("""
                SELECT g.kind, g.method, g.route, g.exception_class, g.total, g.last_day, g.last_week,
                       g.first_seen, g.last_seen, latest.status, latest.message
                FROM (
                    SELECT kind, method, route, exception_class,
                           COUNT(*) AS total,
                           SUM(CASE WHEN occurred_at >= ? THEN 1 ELSE 0 END) AS last_day,
                           SUM(CASE WHEN occurred_at >= ? THEN 1 ELSE 0 END) AS last_week,
                           MIN(occurred_at) AS first_seen,
                           MAX(occurred_at) AS last_seen
                    FROM server_errors
                    GROUP BY kind, method, route, exception_class
                ) g
                OUTER APPLY (
                    SELECT TOP(1) x.status, x.message
                    FROM server_errors x
                    WHERE x.kind = g.kind
                      AND ISNULL(x.method, '') = ISNULL(g.method, '')
                      AND ISNULL(x.route, '') = ISNULL(g.route, '')
                      AND ISNULL(x.exception_class, '') = ISNULL(g.exception_class, '')
                    ORDER BY x.occurred_at DESC, x.id DESC
                ) latest
                ORDER BY g.last_seen DESC
                """, (rs, rowNum) -> new AdminErrorsDto.Group(
                rs.getString("kind"), rs.getString("method"), rs.getString("route"),
                rs.getString("exception_class"), rs.getLong("total"), rs.getLong("last_day"),
                rs.getLong("last_week"), instant(rs, "first_seen"), instant(rs, "last_seen"),
                rs.getInt("status"), rs.getString("message")), utc(dayAgo), utc(weekAgo));
    }

    /** The newest errors one by one, with the login's email when one was signed in. */
    public List<AdminErrorsDto.Occurrence> recentErrors(int limit) {
        return jdbc.query("""
                SELECT TOP(%d) e.id, e.occurred_at, e.kind, e.status, e.method, e.route, e.exception_class,
                       e.message, e.correlation_id, e.client_build, u.email
                FROM server_errors e
                LEFT JOIN users u ON u.id = e.user_id
                ORDER BY e.occurred_at DESC, e.id DESC
                """.formatted(limit), (rs, rowNum) -> new AdminErrorsDto.Occurrence(
                rs.getLong("id"), instant(rs, "occurred_at"), rs.getString("kind"), rs.getInt("status"),
                rs.getString("method"), rs.getString("route"), rs.getString("exception_class"),
                rs.getString("message"), rs.getString("correlation_id"), rs.getString("client_build"),
                rs.getString("email")));
    }

    // ---- page counts ------------------------------------------------------------------------

    /** Each page's views today, in the last 7 days and in the last 30 (UTC days), busiest first. */
    public List<AdminPageViewsDto.Page> pages(LocalDate today) {
        return jdbc.query("""
                SELECT source, page,
                       SUM(CASE WHEN view_date = ? THEN views ELSE 0 END) AS today,
                       SUM(CASE WHEN view_date >= ? THEN views ELSE 0 END) AS last_week,
                       SUM(views) AS last_month
                FROM page_view_days
                WHERE view_date >= ?
                GROUP BY source, page
                ORDER BY SUM(views) DESC
                """, (rs, rowNum) -> new AdminPageViewsDto.Page(
                rs.getString("source"), rs.getString("page"), rs.getLong("today"),
                rs.getLong("last_week"), rs.getLong("last_month")),
                today, today.minusDays(6), today.minusDays(29));
    }

    /** Views per day per source, oldest first, for the last {@code days} days. */
    public List<AdminPageViewsDto.Day> days(LocalDate today, int days) {
        return jdbc.query("""
                SELECT view_date,
                       SUM(CASE WHEN source = 'MARKETING' THEN views ELSE 0 END) AS marketing,
                       SUM(CASE WHEN source = 'APP' THEN views ELSE 0 END) AS app
                FROM page_view_days
                WHERE view_date >= ?
                GROUP BY view_date
                ORDER BY view_date
                """, (rs, rowNum) -> new AdminPageViewsDto.Day(
                rs.getObject("view_date", LocalDate.class), rs.getLong("marketing"), rs.getLong("app")),
                today.minusDays(days - 1L));
    }

    /** Sites that linked to the marketing site in the last 30 days, most visits first. */
    public List<AdminPageViewsDto.Referrer> referrers(LocalDate today) {
        return jdbc.query("""
                SELECT TOP(20) referrer_host, SUM(views) AS views
                FROM page_view_days
                WHERE source = 'MARKETING' AND referrer_host <> '' AND view_date >= ?
                GROUP BY referrer_host
                ORDER BY SUM(views) DESC
                """, (rs, rowNum) -> new AdminPageViewsDto.Referrer(rs.getString("referrer_host"),
                rs.getLong("views")), today.minusDays(29));
    }

    /**
     * The last 30 days from first visit to first workout. Page counts are anonymous, so the steps
     * cannot be joined person by person: each is its own count, and they are comparable only as
     * proportions.
     */
    public AdminPageViewsDto.Funnel funnel(LocalDate today, Instant since) {
        LocalDate from = today.minusDays(29);
        return jdbc.queryForObject("""
                SELECT
                  (SELECT ISNULL(SUM(views), 0) FROM page_view_days
                    WHERE source = 'MARKETING' AND view_date >= ?) AS marketing_views,
                  (SELECT ISNULL(SUM(views), 0) FROM page_view_days
                    WHERE source = 'APP' AND page = '/register' AND view_date >= ?) AS sign_up_views,
                  (SELECT COUNT(*) FROM registration_events
                    WHERE event_type = 'REGISTER_STARTED' AND created_at >= ?) AS sign_ups_started,
                  (SELECT COUNT(*) FROM registration_events
                    WHERE event_type IN ('CONFIRM_SUCCESS', 'SOCIAL_SIGN_UP') AND created_at >= ?) AS households_created,
                  (SELECT COUNT(*) FROM accounts a
                    WHERE a.created_at >= ?
                      AND EXISTS (SELECT 1 FROM workout_sessions s JOIN people p ON p.id = s.person_id
                                  WHERE p.account_id = a.id)) AS logged_a_workout
                """, (rs, rowNum) -> new AdminPageViewsDto.Funnel(
                rs.getLong("marketing_views"), rs.getLong("sign_up_views"), rs.getLong("sign_ups_started"),
                rs.getLong("households_created"), rs.getLong("logged_a_workout")),
                from, from, utc(since), utc(since), utc(since));
    }

    private static LocalDateTime utc(Instant instant) {
        return LocalDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    // DATETIME2 holds UTC wall-clock time; read it as such (see AdminUsageRepository).
    private static Instant instant(ResultSet rs, String column) throws SQLException {
        LocalDateTime value = rs.getObject(column, LocalDateTime.class);
        return value == null ? null : value.toInstant(ZoneOffset.UTC);
    }
}
