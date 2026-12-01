package com.worktrac.backend.admin;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;

/**
 * The admin portal's usage numbers: one grouped statement per question, across every account.
 *
 * <p>Like the rest of {@code AdminService}, this deliberately reads across tenants, and is reachable
 * only through {@code /api/admin/**}. Every statement is a GROUP BY over a whole table rather than a
 * lookup per row, so the Accounts, People and Logins lists cost the same number of round trips for
 * ten households as for ten thousand.
 *
 * <p>{@code users.password_hash} is read only as {@code IS NOT NULL} -- "does this login have a
 * password" -- and never selected. No hashed value leaves this class (admin-portal.md).
 */
@Repository
public class AdminUsageRepository {

    private final JdbcTemplate jdbc;

    public AdminUsageRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ---- per account ------------------------------------------------------------------------

    public Map<Long, Long> routinesByAccount() {
        return longMap("""
                SELECT p.account_id, COUNT(*)
                FROM routines r JOIN people p ON p.id = r.person_id
                GROUP BY p.account_id
                """);
    }

    /** A household's own exercises, not the shared library, and not ones it has deleted. */
    public Map<Long, Long> customExercisesByAccount() {
        return longMap("""
                SELECT account_id, COUNT(*)
                FROM exercises
                WHERE account_id IS NOT NULL AND is_deleted = 0
                GROUP BY account_id
                """);
    }

    public Map<Long, Long> checkInsByAccount() {
        return longMap("""
                SELECT p.account_id, COUNT(*)
                FROM check_ins c JOIN people p ON p.id = c.person_id
                GROUP BY p.account_id
                """);
    }

    /** How many of each household's logins can sign in each way. A login may count under several. */
    public Map<Long, SignInCounts> signInCountsByAccount() {
        Map<Long, SignInCounts> result = new HashMap<>();
        jdbc.query("""
                SELECT m.account_id,
                       SUM(CASE WHEN u.password_hash IS NOT NULL THEN 1 ELSE 0 END) AS password_logins,
                       SUM(ISNULL(ids.apple, 0)) AS apple_logins,
                       SUM(ISNULL(ids.google, 0)) AS google_logins
                FROM account_memberships m
                JOIN users u ON u.id = m.user_id
                LEFT JOIN (""" + IDENTITY_FLAGS + """
                ) ids ON ids.user_id = u.id
                GROUP BY m.account_id
                """, rs -> {
            result.put(rs.getLong(1), new SignInCounts(rs.getLong(2), rs.getLong(3), rs.getLong(4)));
        });
        return result;
    }

    /**
     * Last day any of the household's logins used Huddle, and on how many distinct days since
     * {@code since}. A login in two households counts in both: activity is per login, not per
     * household.
     */
    public Map<Long, Activity> activityByAccount(LocalDate since) {
        Map<Long, Activity> result = new HashMap<>();
        jdbc.query("""
                SELECT m.account_id,
                       MAX(a.activity_date),
                       COUNT(DISTINCT CASE WHEN a.activity_date >= ? THEN a.activity_date END)
                FROM account_memberships m
                JOIN login_activity_days a ON a.user_id = m.user_id
                GROUP BY m.account_id
                """, rs -> {
            result.put(rs.getLong(1), new Activity(rs.getObject(2, LocalDate.class), rs.getLong(3), List.of(), null));
        }, since);
        Map<Long, List<String>> platforms = platformsSince("""
                SELECT DISTINCT m.account_id, a.platform
                FROM account_memberships m
                JOIN login_activity_days a ON a.user_id = m.user_id
                WHERE a.activity_date >= ?
                """, since);
        result.replaceAll((id, activity) -> activity.withPlatforms(platforms.getOrDefault(id, List.of())));
        return result;
    }

    // ---- per person -------------------------------------------------------------------------

    public Map<Long, Long> routinesByPerson() {
        return longMap("SELECT person_id, COUNT(*) FROM routines GROUP BY person_id");
    }

    public Map<Long, Long> sessionsByPerson() {
        return longMap("SELECT person_id, COUNT(*) FROM workout_sessions GROUP BY person_id");
    }

    public Map<Long, Long> setsByPerson() {
        return longMap("SELECT person_id, COUNT(*) FROM workout_sets GROUP BY person_id");
    }

    public Map<Long, Long> checkInsByPerson() {
        return longMap("SELECT person_id, COUNT(*) FROM check_ins GROUP BY person_id");
    }

    public Map<Long, Instant> lastWorkoutByPerson() {
        Map<Long, Instant> result = new HashMap<>();
        jdbc.query("SELECT person_id, MAX(started_at) FROM workout_sessions GROUP BY person_id", rs -> {
            result.put(rs.getLong(1), instant(rs, 2));
        });
        return result;
    }

    /** The email of the login that signs in as each person, for people who have one. */
    public Map<Long, String> loginEmailByPerson() {
        Map<Long, String> result = new HashMap<>();
        jdbc.query("""
                SELECT m.person_id, MIN(u.email)
                FROM account_memberships m JOIN users u ON u.id = m.user_id
                WHERE m.person_id IS NOT NULL
                GROUP BY m.person_id
                """, rs -> {
            result.put(rs.getLong(1), rs.getString(2));
        });
        return result;
    }

    // ---- per login --------------------------------------------------------------------------

    /** Every login in every household: one row per membership, so a login in two households is two rows. */
    public List<LoginRow> logins() {
        List<LoginRow> rows = new ArrayList<>();
        jdbc.query("""
                SELECT u.id AS user_id, u.email, u.role, u.created_at AS user_created_at, u.locked_until,
                       CASE WHEN u.password_hash IS NOT NULL THEN 1 ELSE 0 END AS has_password,
                       m.account_id, a.name AS account_name, m.account_role, p.name AS person_name,
                       m.created_at AS joined_at
                FROM account_memberships m
                JOIN users u ON u.id = m.user_id
                JOIN accounts a ON a.id = m.account_id
                LEFT JOIN people p ON p.id = m.person_id
                ORDER BY u.created_at DESC, u.id DESC, m.account_id
                """, rs -> {
            rows.add(new LoginRow(
                    rs.getLong("user_id"), rs.getString("email"), rs.getString("role"),
                    instant(rs, "user_created_at"), instant(rs, "locked_until"),
                    rs.getInt("has_password") == 1, rs.getLong("account_id"), rs.getString("account_name"),
                    rs.getString("account_role"), rs.getString("person_name"),
                    instant(rs, "joined_at")));
        });
        return rows;
    }

    /** Each login's Apple/Google identities, provider name to when it was last used to sign in. */
    public Map<Long, Map<String, Instant>> identitiesByUser() {
        Map<Long, Map<String, Instant>> result = new HashMap<>();
        jdbc.query("SELECT user_id, provider, last_used_at FROM user_identities ORDER BY provider", rs -> {
            result.computeIfAbsent(rs.getLong(1), id -> new LinkedHashMap<>())
                    .put(rs.getString(2), instant(rs, 3));
        });
        return result;
    }

    public Map<Long, Activity> activityByUser(LocalDate since) {
        Map<Long, Activity> result = new HashMap<>();
        jdbc.query("""
                SELECT user_id,
                       MAX(activity_date),
                       COUNT(DISTINCT CASE WHEN activity_date >= ? THEN activity_date END)
                FROM login_activity_days
                GROUP BY user_id
                """, rs -> {
            result.put(rs.getLong(1), new Activity(rs.getObject(2, LocalDate.class), rs.getLong(3), List.of(), null));
        }, since);
        Map<Long, List<String>> platforms = platformsSince(
                "SELECT DISTINCT user_id, platform FROM login_activity_days WHERE activity_date >= ?", since);
        Map<Long, String> builds = new HashMap<>();
        // The build seen on the login's most recent day. Within a day, the app's build wins over the
        // web's, since an App Store build is the one that can be months behind.
        jdbc.query("""
                SELECT user_id, client_build FROM (
                    SELECT user_id, client_build,
                           ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY activity_date DESC,
                               CASE platform WHEN 'IOS' THEN 0 WHEN 'ANDROID' THEN 1 WHEN 'WEB' THEN 2 ELSE 3 END) AS rn
                    FROM login_activity_days
                ) latest
                WHERE rn = 1
                """, rs -> {
            builds.put(rs.getLong(1), rs.getString(2));
        });
        result.replaceAll((id, activity) -> activity
                .withPlatforms(platforms.getOrDefault(id, List.of()))
                .withLatestBuild(builds.get(id)));
        return result;
    }

    /** Custom exercises each login added, by its creator stamp (V67). Deleted ones excluded. */
    public Map<Long, Long> customExercisesByCreator() {
        return longMap("""
                SELECT created_by_user_id, COUNT(*)
                FROM exercises
                WHERE account_id IS NOT NULL AND is_deleted = 0 AND created_by_user_id IS NOT NULL
                GROUP BY created_by_user_id
                """);
    }

    // ---- overview ---------------------------------------------------------------------------

    /** Distinct logins seen on or after each of the given days. */
    public long activeLoginsSince(LocalDate since) {
        Long count = jdbc.queryForObject(
                "SELECT COUNT(DISTINCT user_id) FROM login_activity_days WHERE activity_date >= ?",
                Long.class, since);
        return count == null ? 0 : count;
    }

    /** Distinct logins seen on each platform since a day. A login on both counts under both. */
    public Map<String, Long> activeLoginsByPlatformSince(LocalDate since) {
        Map<String, Long> result = new LinkedHashMap<>();
        jdbc.query("""
                SELECT platform, COUNT(DISTINCT user_id)
                FROM login_activity_days
                WHERE activity_date >= ?
                GROUP BY platform
                ORDER BY platform
                """, rs -> {
            result.put(rs.getString(1), rs.getLong(2));
        }, since);
        return result;
    }

    /** Across every login that belongs to a household: how many can sign in each way. */
    public SignInTotals signInTotals() {
        return jdbc.queryForObject("""
                SELECT COUNT(*) AS logins,
                       SUM(CASE WHEN u.password_hash IS NOT NULL THEN 1 ELSE 0 END) AS password_logins,
                       SUM(ISNULL(ids.apple, 0)) AS apple_logins,
                       SUM(ISNULL(ids.google, 0)) AS google_logins,
                       SUM(CASE WHEN u.password_hash IS NULL THEN 1 ELSE 0 END) AS without_password
                FROM users u
                LEFT JOIN (""" + IDENTITY_FLAGS + """
                ) ids ON ids.user_id = u.id
                WHERE EXISTS (SELECT 1 FROM account_memberships m WHERE m.user_id = u.id)
                """, (rs, rowNum) -> new SignInTotals(
                rs.getLong("logins"), rs.getLong("password_logins"), rs.getLong("apple_logins"),
                rs.getLong("google_logins"), rs.getLong("without_password")));
    }

    // ---- helpers ----------------------------------------------------------------------------

    // One row per user with a 0/1 flag per provider. Pre-aggregated in a derived table because
    // T-SQL refuses a subquery inside an aggregate.
    private static final String IDENTITY_FLAGS = """
            SELECT user_id,
                   MAX(CASE WHEN provider = 'APPLE' THEN 1 ELSE 0 END) AS apple,
                   MAX(CASE WHEN provider = 'GOOGLE' THEN 1 ELSE 0 END) AS google
            FROM user_identities
            GROUP BY user_id
            """;

    private Map<Long, Long> longMap(String sql) {
        Map<Long, Long> result = new HashMap<>();
        jdbc.query(sql, rs -> {
            result.put(rs.getLong(1), rs.getLong(2));
        });
        return result;
    }

    private Map<Long, List<String>> platformsSince(String sql, LocalDate since) {
        Map<Long, TreeSet<String>> sets = new HashMap<>();
        jdbc.query(sql, rs -> {
            sets.computeIfAbsent(rs.getLong(1), id -> new TreeSet<>()).add(rs.getString(2));
        }, since);
        Map<Long, List<String>> result = new HashMap<>();
        sets.forEach((id, values) -> result.put(id, List.copyOf(values)));
        return result;
    }

    // DATETIME2 holds UTC wall-clock time (hibernate.jdbc.time_zone: UTC). Read as a LocalDateTime
    // and pinned to UTC, as ExerciseVideoRepository does; getTimestamp would apply the JVM's zone.
    private static Instant instant(ResultSet rs, int column) throws SQLException {
        LocalDateTime value = rs.getObject(column, LocalDateTime.class);
        return value == null ? null : value.toInstant(ZoneOffset.UTC);
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        LocalDateTime value = rs.getObject(column, LocalDateTime.class);
        return value == null ? null : value.toInstant(ZoneOffset.UTC);
    }

    public record SignInCounts(long password, long apple, long google) {
    }

    public record SignInTotals(long logins, long password, long apple, long google, long withoutPassword) {
    }

    public record Activity(LocalDate lastSeen, long activeDays, List<String> platforms, String latestBuild) {
        Activity withPlatforms(List<String> value) {
            return new Activity(lastSeen, activeDays, value, latestBuild);
        }

        Activity withLatestBuild(String value) {
            return new Activity(lastSeen, activeDays, platforms, value);
        }
    }

    public record LoginRow(long userId, String email, String platformRole, Instant createdAt, Instant lockedUntil,
                           boolean hasPassword, long accountId, String accountName, String accountRole,
                           String personName, Instant joinedAt) {
    }
}
