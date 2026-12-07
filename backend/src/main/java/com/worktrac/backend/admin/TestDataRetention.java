package com.worktrac.backend.admin;

import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Deletes the e2e suites' test data from lower once it is two weeks old, so lower stops
 * accumulating it (~170,000 test households by 2026-12-06, which made the admin portal time out).
 *
 * <p>⚠️ <b>LOWER ONLY, by {@code @Profile}</b>: the bean does not exist anywhere else, the same
 * safety net as {@link TestDataAdminController}. Locally, e2e's global teardown cleans up after
 * every run instead; production has no test data to find.
 *
 * <p><b>Two weeks</b>, not a day: a long-running test (the barrage, a household seeded for a manual
 * test pass) must not lose its data mid-run. Nate's call, 2026-12-06.
 *
 * <p><b>Every 30 minutes, not at a fixed hour.</b> Lower scales to zero when idle, and a job only
 * fires while a replica is up, so a "03:00 nightly" job would mostly never run. This runs whenever
 * lower is awake, which is whenever anyone is testing against it.
 *
 * <p><b>On its own thread.</b> Spring's scheduler has ONE thread for every {@code @Scheduled} job,
 * including the access-invalidation replay every ~2s and the outbox poll. A sweep that held it for
 * minutes would delay both. So the scheduled method only hands the sweep to {@link #worker} and
 * returns; the ShedLock lock (held for {@code lockAtLeastFor}, far longer than {@link #BUDGET})
 * still keeps it to one replica per interval.
 *
 * <p><b>Gently.</b> Each tick works for at most {@link #BUDGET} and rests between batches for as
 * long as each took, so lower's small database is never pinned while tests run against it. A large
 * backlog therefore takes several ticks; each batch commits on its own, so nothing is redone.
 */
@Component
@Profile("lower")
public class TestDataRetention implements DisposableBean {

    private static final Logger log = LoggerFactory.getLogger(TestDataRetention.class);

    static final Duration MIN_AGE = Duration.ofDays(14);
    static final Duration BUDGET = Duration.ofMinutes(4);

    private final TestDataCleanupService cleanupService;
    private final Clock clock;
    private final AtomicBoolean sweeping = new AtomicBoolean();
    private final ExecutorService worker = Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "test-data-retention");
        thread.setDaemon(true);
        return thread;
    });

    public TestDataRetention(TestDataCleanupService cleanupService, Clock clock) {
        this.cleanupService = cleanupService;
        this.clock = clock;
    }

    // First run 10 minutes after startup, clear of the post-deploy @critical e2e gate's busiest stretch.
    @Scheduled(fixedDelayString = "PT30M", initialDelayString = "PT10M")
    @SchedulerLock(name = "testDataRetention", lockAtLeastFor = "PT29M", lockAtMostFor = "PT29M")
    public void sweepInBackground() {
        if (!sweeping.compareAndSet(false, true)) {
            return;
        }
        worker.execute(() -> {
            try {
                sweep();
            } catch (RuntimeException e) {
                // Logged, not rethrown: the next tick retries, and every batch that committed stays done.
                log.warn("Test-data retention sweep failed; the next run retries", e);
            } finally {
                sweeping.set(false);
            }
        });
    }

    /** One sweep, on the caller's thread. */
    public AdminTestDataPreviewDto sweep() {
        return cleanupService.deleteOlderThan(clock.instant().minus(MIN_AGE), BUDGET, true);
    }

    @Override
    public void destroy() {
        worker.shutdownNow();
    }
}
