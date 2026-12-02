package com.worktrac.backend.common;

import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * At most {@code max} rows per fixed window, per replica, for a table that a request with nobody
 * signed in can add a row to. What the cap drops is counted and logged once the window turns, not
 * stored.
 *
 * <p>Three tables needed it, and each had the same hole: a REFUSAL still wrote a row. The sign-up
 * limiter refused the email but recorded {@code REGISTER_RATE_LIMITED} for every refused request; a
 * confirm for an address with no sign-up recorded {@code CONFIRM_NOT_FOUND} with no limit at all; a
 * billing webhook whose signature did not verify recorded a rejection. So a loop of anonymous
 * requests grew {@code registration_events} or {@code billing_events} without bound, on a Basic-tier
 * database (pre-1.6 security review, 2026-12-02). {@code server_errors} already had this bound
 * ({@link ServerErrorRecorder}); this is that bound, shared.
 *
 * <p>Crude on purpose: the point is a bound, not fairness. A flood can crowd a real refusal out of a
 * window -- the log line still says how many were dropped. Never put it in front of a row a real
 * person's outcome depends on (a sign-up starting, an email sent or failed, a webhook applied): those
 * are bounded by the limits that let them happen, and the Activity tab must never lose one.
 */
public final class RecordingCap {

    private static final Logger log = LoggerFactory.getLogger(RecordingCap.class);

    private final String what;
    private final long windowSeconds;
    private final int max;

    private final AtomicLong window = new AtomicLong(-1);
    private final AtomicInteger inWindow = new AtomicInteger();
    private final AtomicInteger droppedInWindow = new AtomicInteger();

    public RecordingCap(String what, Duration window, int max) {
        this.what = what;
        this.windowSeconds = window.toSeconds();
        this.max = max;
    }

    /** True while this window still has room; counts a drop otherwise. Never throws. */
    public boolean tryRecord(Instant now) {
        long current = now.getEpochSecond() / windowSeconds;
        long previous = window.getAndSet(current);
        if (previous != current) {
            int dropped = droppedInWindow.getAndSet(0);
            inWindow.set(0);
            if (dropped > 0) {
                log.warn("{}: {} more in the last {}s were not recorded (cap {} per {}s)",
                        what, dropped, windowSeconds, max, windowSeconds);
            }
        }
        if (inWindow.incrementAndGet() > max) {
            droppedInWindow.incrementAndGet();
            return false;
        }
        return true;
    }

    public int max() {
        return max;
    }
}
