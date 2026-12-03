package com.worktrac.backend.common;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * Runs small database writes that a request only OBSERVES -- the admin portal's login activity,
 * server errors and page counts -- on one background thread, so they can never slow or fail the
 * request that caused them. The one mechanism for that job; each recorder owns its own instance so
 * a flood of one kind cannot crowd out another.
 *
 * <p>Best-effort, and it says exactly what it drops (admin-portal.md):
 * <ul>
 *   <li>a write submitted while the queue is full;</li>
 *   <li>a write that fails, and then every write for {@link #BACKOFF}, so a database that is down
 *       is not hammered with inserts on top of the requests already failing against it;</li>
 *   <li>a write the database refuses for its DATA (a foreign key, a check constraint): that one
 *       write only. It is no sign the database is in trouble, so nothing pauses -- one login
 *       deleted mid-request used to stop every login's activity being recorded for five
 *       minutes -- and {@code onDropped} is NOT called, because the same row would be refused
 *       again, so there is nothing to retry;</li>
 *   <li>anything still queued at shutdown.</li>
 * </ul>
 * Otherwise a dropped write calls its {@code onDropped} callback, so a recorder that remembers
 * "already written" can forget it and try again later. A duplicate key counts as written: another
 * replica got there first.
 */
public class BestEffortWriter {

    private static final Logger log = LoggerFactory.getLogger(BestEffortWriter.class);

    public static final Duration BACKOFF = Duration.ofMinutes(5);

    private final String name;
    private final Clock clock;
    private final ExecutorService executor;
    private volatile Instant pausedUntil = Instant.MIN;

    public BestEffortWriter(String name, int queueCapacity, Clock clock) {
        this(name, clock, new ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS,
                new ArrayBlockingQueue<>(queueCapacity), runnable -> {
                    Thread thread = new Thread(runnable, name);
                    thread.setDaemon(true);
                    return thread;
                }, new ThreadPoolExecutor.AbortPolicy()));
    }

    /** For tests: run writes on the given executor (a direct one makes them synchronous). */
    public BestEffortWriter(String name, Clock clock, ExecutorService executor) {
        this.name = name;
        this.clock = clock;
        this.executor = executor;
    }

    /** True while writes are being refused after a failure. */
    public boolean isPaused() {
        return clock.instant().isBefore(pausedUntil);
    }

    /**
     * Queues {@code write}. Never throws. Returns false, and calls {@code onDropped}, when the write
     * is refused outright (paused, or the queue is full); a write that later fails calls it too.
     */
    public boolean submit(Runnable write, Runnable onDropped) {
        if (isPaused()) {
            runQuietly(onDropped);
            return false;
        }
        try {
            executor.execute(() -> run(write, onDropped));
            return true;
        } catch (RejectedExecutionException full) {
            runQuietly(onDropped);
            return false;
        }
    }

    private void run(Runnable write, Runnable onDropped) {
        try {
            write.run();
        } catch (DuplicateKeyException anotherReplicaWroteIt) {
            // Written either way. (A DataIntegrityViolationException too, so it must come first.)
        } catch (DataIntegrityViolationException refusedForItsData) {
            // This row, not the database: drop it alone, without pausing or offering a retry.
            log.warn("{}: write refused by a constraint, dropped: {}", name, refusedForItsData.getMessage());
        } catch (DataAccessException e) {
            pausedUntil = clock.instant().plus(BACKOFF);
            runQuietly(onDropped);
            log.warn("{}: write dropped, pausing writes for {}: {}", name, BACKOFF, e.getMessage());
        } catch (RuntimeException e) {
            runQuietly(onDropped);
            log.warn("{}: write dropped: {}", name, e.toString());
        }
    }

    private static void runQuietly(Runnable callback) {
        if (callback == null) {
            return;
        }
        try {
            callback.run();
        } catch (RuntimeException ignored) {
            // A bookkeeping callback must not turn a dropped write into a failure.
        }
    }

    /** Waits for queued writes to finish. For tests, which read the table right after a request. */
    public void awaitIdle(Duration timeout) throws InterruptedException {
        // Wall time, not the injected Clock: a test's MutableClock stands still.
        long deadline = System.nanoTime() + timeout.toNanos();
        while (executor instanceof ThreadPoolExecutor pool
                && (pool.getActiveCount() > 0 || !pool.getQueue().isEmpty())
                && System.nanoTime() < deadline) {
            Thread.sleep(20);
        }
    }

    /** Clears a backoff. For tests. */
    public void resume() {
        pausedUntil = Instant.MIN;
    }

    public void shutdown() {
        executor.shutdownNow();
    }
}
