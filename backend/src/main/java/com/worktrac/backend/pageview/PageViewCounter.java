package com.worktrac.backend.pageview;

import com.worktrac.backend.common.BestEffortWriter;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;

/**
 * Adds one to a page's count for today ({@code page_view_days}, V114), off the request thread
 * through {@link BestEffortWriter}. A count lost to a full queue, a database failure or a shutdown is
 * simply not counted: these numbers are approximate by nature, and nothing relies on them.
 */
@Component
public class PageViewCounter {

    private static final String UPDATE_SQL = """
            UPDATE page_view_days SET views = views + 1
            WHERE view_date = ? AND source = ? AND page = ? AND referrer_host = ?
            """;
    private static final String INSERT_SQL = """
            INSERT INTO page_view_days (view_date, source, page, referrer_host, views) VALUES (?, ?, ?, ?, 1)
            """;

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final BestEffortWriter writer;

    @Autowired
    public PageViewCounter(JdbcTemplate jdbc, Clock clock) {
        this(jdbc, clock, new BestEffortWriter("page-views", 1000, clock));
    }

    public PageViewCounter(JdbcTemplate jdbc, Clock clock, BestEffortWriter writer) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.writer = writer;
    }

    /** {@code page} and {@code referrerHost} must already be normalized (PagePaths). */
    public void count(String source, String page, String referrerHost) {
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        writer.submit(() -> increment(today, source, page, referrerHost), null);
    }

    private void increment(LocalDate day, String source, String page, String referrerHost) {
        if (jdbc.update(UPDATE_SQL, day, source, page, referrerHost) > 0) {
            return;
        }
        try {
            jdbc.update(INSERT_SQL, day, source, page, referrerHost);
        } catch (DuplicateKeyException anotherReplicaInsertedIt) {
            // Its row exists now, so this view is an increment like any other.
            jdbc.update(UPDATE_SQL, day, source, page, referrerHost);
        }
    }

    /** For tests, which read the table right after a request. */
    public void awaitIdle(Duration timeout) throws InterruptedException {
        writer.awaitIdle(timeout);
    }

    @PreDestroy
    void shutdown() {
        writer.shutdown();
    }
}
