package com.worktrac.backend.activity;

import com.worktrac.backend.common.BestEffortWriter;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import jakarta.annotation.PreDestroy;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Notes that a login used Huddle today, on which platform: one {@code login_activity_days} row per
 * (login, UTC day, platform), for the admin portal's "last seen" / "days active" / iOS-vs-web.
 *
 * <p>Called by {@code JwtAuthenticationFilter} on every authenticated request, so it costs nothing
 * on all but the first request of a login's day: an in-memory map remembers what this replica has
 * already written today, and every later request is a map lookup. The one write a day goes through
 * {@link BestEffortWriter}, off the request thread, so a slow or absent database can neither slow
 * nor fail a request this only observes. A dropped write releases the day's claim, so that login's
 * next request tries again (after the writer's backoff, if the database failed). Another replica
 * writing the same row is harmless: the insert is guarded, and a lost race is a duplicate key.
 */
@Component
public class LoginActivityRecorder {

    // Generous for a household app's login count; only a bound against a pathological leak. Cleared
    // wholesale rather than evicted, which costs one redundant (guarded) insert per login afterwards.
    private static final int MAX_REMEMBERED = 50_000;
    private static final int CLIENT_BUILD_MAX = 40;

    private static final String INSERT_SQL = """
            INSERT INTO login_activity_days (user_id, activity_date, platform, client_build)
            SELECT ?, ?, ?, ?
            WHERE NOT EXISTS (
                SELECT 1 FROM login_activity_days
                WHERE user_id = ? AND activity_date = ? AND platform = ?)
            """;

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final BestEffortWriter writer;

    // "userId:PLATFORM" -> the day this replica last wrote (or is writing) that row.
    private final Map<String, LocalDate> recorded = new ConcurrentHashMap<>();

    @Autowired
    public LoginActivityRecorder(JdbcTemplate jdbc, Clock clock) {
        this(jdbc, clock, new BestEffortWriter("login-activity", 1000, clock));
    }

    LoginActivityRecorder(JdbcTemplate jdbc, Clock clock, BestEffortWriter writer) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.writer = writer;
    }

    /**
     * @param clientHeader the sanitized {@code X-Huddle-Client} value ({@code "ios/1.5.0+46"}), or
     *                     null for a caller that sends none
     */
    public void record(Long userId, String clientHeader) {
        if (userId == null || writer.isPaused()) {
            return;
        }
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        Platform platform = Platform.of(clientHeader);
        String key = userId + ":" + platform.name();
        if (today.equals(recorded.put(key, today))) {
            return;
        }
        if (recorded.size() > MAX_REMEMBERED) {
            recorded.clear();
            recorded.put(key, today);
        }
        String build = clientHeader == null ? null
                : clientHeader.substring(0, Math.min(clientHeader.length(), CLIENT_BUILD_MAX));
        writer.submit(
                () -> jdbc.update(INSERT_SQL, userId, today, platform.name(), build, userId, today, platform.name()),
                () -> recorded.remove(key, today));
    }

    /** Waits for queued writes to finish. For tests, which read the table right after a request. */
    public void awaitIdle(Duration timeout) throws InterruptedException {
        writer.awaitIdle(timeout);
    }

    /** Forget what this replica has written, so the next request writes again. For tests. */
    public void forgetForTests() {
        recorded.clear();
        writer.resume();
    }

    @PreDestroy
    void shutdown() {
        writer.shutdown();
    }

    /** Which app a request came from, from the first segment of {@code X-Huddle-Client}. */
    public enum Platform {
        IOS, ANDROID, WEB, OTHER;

        static Platform of(String clientHeader) {
            if (clientHeader == null) {
                return OTHER;
            }
            int slash = clientHeader.indexOf('/');
            String prefix = (slash < 0 ? clientHeader : clientHeader.substring(0, slash)).toLowerCase();
            return switch (prefix) {
                case "ios" -> IOS;
                case "android" -> ANDROID;
                case "web" -> WEB;
                default -> OTHER;
            };
        }
    }
}
