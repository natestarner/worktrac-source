package com.worktrac.backend.common;

import com.worktrac.backend.security.RequestDiagnosticsFilter;
import jakarta.annotation.PreDestroy;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;

/**
 * Keeps a row for each server-side failure a request was answered with, for the admin portal's
 * Errors tab ({@code server_errors}, V113). Called from {@code GlobalExceptionHandler}'s 5xx
 * handlers only: a 4xx is the caller's mistake, not ours.
 *
 * <p>It must never make a failing request worse, so:
 * <ul>
 *   <li>everything is read on the request thread (the MDC is thread-local) and written on
 *       {@link BestEffortWriter}'s, so a database that is the CAUSE of the error is not also made to
 *       hold up the error response;</li>
 *   <li>at most {@link #PER_MINUTE} rows a minute per replica, so an outage of thousands of
 *       identical failures costs one minute's sample, not thousands of inserts. What the cap drops is
 *       logged, not stored;</li>
 *   <li>it never throws.</li>
 * </ul>
 *
 * <p>What it cannot see: a database that is fully down. Recording is itself a write, so those rows
 * are dropped with everything else, and the outage shows in the container log and the Azure alerts
 * instead. What it is for is everything else -- a deadlock, a timeout, a constraint violation, a
 * bug that 500s one endpoint -- which today is visible only to someone reading KQL.
 */
@Component
public class ServerErrorRecorder {

    private static final Logger log = LoggerFactory.getLogger(ServerErrorRecorder.class);

    public static final int PER_MINUTE = 60;
    private static final int MESSAGE_MAX = 1000;
    private static final int ROUTE_MAX = 200;
    private static final int CLASS_MAX = 200;
    private static final int CLIENT_MAX = 40;
    // A path segment that is an id: digits, or a long hex/uuid-ish token (temp ids, video ids).
    private static final Pattern ID_SEGMENT = Pattern.compile("^(\\d+|[0-9A-Za-z_-]*\\d[0-9A-Za-z_-]{15,})$");

    private static final String INSERT_SQL = """
            INSERT INTO server_errors (occurred_at, kind, status, method, route, exception_class, message,
                                       correlation_id, user_id, client_build)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """;

    public enum Kind { DATABASE, SERVER, UNAVAILABLE }

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final BestEffortWriter writer;

    private final AtomicLong windowMinute = new AtomicLong(-1);
    private final AtomicInteger inWindow = new AtomicInteger();
    private final AtomicInteger droppedInWindow = new AtomicInteger();

    @Autowired
    public ServerErrorRecorder(JdbcTemplate jdbc, Clock clock) {
        this(jdbc, clock, new BestEffortWriter("server-errors", 200, clock));
    }

    public ServerErrorRecorder(JdbcTemplate jdbc, Clock clock, BestEffortWriter writer) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.writer = writer;
    }

    public void record(Kind kind, int status, HttpServletRequest request, Throwable error) {
        try {
            Instant now = clock.instant();
            if (!withinCap(now)) {
                return;
            }
            String method = request == null ? null : truncate(request.getMethod(), 10);
            String route = request == null ? null : normalizeRoute(request.getRequestURI());
            String exceptionClass = error == null ? null : truncate(error.getClass().getName(), CLASS_MAX);
            String message = error == null ? null : truncate(messageOf(error), MESSAGE_MAX);
            String correlationId = MDC.get(RequestDiagnosticsFilter.CORRELATION_ID_MDC_KEY);
            String client = truncate(MDC.get(RequestDiagnosticsFilter.CLIENT_MDC_KEY), CLIENT_MAX);
            Long userId = parseLong(MDC.get(RequestDiagnosticsFilter.USER_ID_MDC_KEY));
            LocalDateTime occurredAt = LocalDateTime.ofInstant(now, ZoneOffset.UTC);
            writer.submit(() -> jdbc.update(INSERT_SQL, occurredAt, kind.name(), status, method, route,
                    exceptionClass, message, correlationId, userId, client), null);
        } catch (RuntimeException unexpected) {
            log.warn("Server error not recorded: {}", unexpected.toString());
        }
    }

    // A fixed one-minute window per replica. Crude on purpose: the point is a bound, not fairness.
    private boolean withinCap(Instant now) {
        long minute = now.getEpochSecond() / 60;
        long previous = windowMinute.getAndSet(minute);
        if (previous != minute) {
            int dropped = droppedInWindow.getAndSet(0);
            inWindow.set(0);
            if (dropped > 0) {
                log.warn("Server errors: {} more in the last minute were not recorded (cap {}/minute)",
                        dropped, PER_MINUTE);
            }
        }
        if (inWindow.incrementAndGet() > PER_MINUTE) {
            droppedInWindow.incrementAndGet();
            return false;
        }
        return true;
    }

    /** "/api/people/42/sets/9001" -> "/api/people/{id}/sets/{id}". Never a query string. */
    static String normalizeRoute(String uri) {
        if (uri == null) {
            return null;
        }
        String[] segments = uri.split("/", -1);
        for (int i = 0; i < segments.length; i++) {
            if (ID_SEGMENT.matcher(segments[i]).matches()) {
                segments[i] = "{id}";
            }
        }
        return truncate(String.join("/", segments), ROUTE_MAX);
    }

    // The deepest cause's message is usually the one that says what happened (the driver's, under
    // Spring's wrapper), so it is appended when it differs.
    private static String messageOf(Throwable error) {
        String top = String.valueOf(error.getMessage());
        Throwable root = error;
        while (root.getCause() != null && root.getCause() != root) {
            root = root.getCause();
        }
        if (root == error || root.getMessage() == null || top.contains(root.getMessage())) {
            return top;
        }
        return top + " | caused by " + root.getClass().getSimpleName() + ": " + root.getMessage();
    }

    private static String truncate(String value, int max) {
        if (value == null) {
            return null;
        }
        return value.length() <= max ? value : value.substring(0, max);
    }

    private static Long parseLong(String value) {
        try {
            return value == null ? null : Long.valueOf(value);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** For tests, which read the table right after a request. */
    public void awaitIdle(java.time.Duration timeout) throws InterruptedException {
        writer.awaitIdle(timeout);
    }

    @PreDestroy
    void shutdown() {
        writer.shutdown();
    }
}
