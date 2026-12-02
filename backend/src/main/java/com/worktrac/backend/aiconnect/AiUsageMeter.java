package com.worktrac.backend.aiconnect;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.worktrac.backend.config.RunsOnEveryReplica;
import jakarta.annotation.PreDestroy;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Counts AI tool calls, per connection per UTC day, and shares the counts through the database.
 *
 * <p>⚠️ Each replica counts in memory and ADDS its counts to {@code ai_usage_daily} about once a
 * minute (and when it shuts down), so a tool call costs no database write. The household's daily
 * limit and Settings both read the database total, plus this replica's not-yet-flushed counts, so
 * the limit holds however many replicas are running. A crashed replica loses at most a minute of
 * COUNTS -- never data -- which leaves the daily limit that much looser for a day.
 *
 * <p>Also keeps {@code last_used_at} for Settings, written on the same flush.
 */
@Component
public class AiUsageMeter {

    private static final Logger log = LoggerFactory.getLogger(AiUsageMeter.class);

    private record Key(long connectionId, long accountId, LocalDate day) {
    }

    private static final class Counts {
        final AtomicInteger calls = new AtomicInteger();
        final AtomicInteger refused = new AtomicInteger();
    }

    private final AiConnectStore store;
    private final Clock clock;
    private final Map<Key, Counts> pending = new ConcurrentHashMap<>();
    private final Map<Long, AtomicLong> lastUsed = new ConcurrentHashMap<>();
    // The database's total for (account, day), re-read at most every 30 seconds per replica.
    private final Cache<String, Integer> flushedTotals = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofSeconds(30)).maximumSize(50_000).build();

    public AiUsageMeter(AiConnectStore store, Clock clock) {
        this.store = store;
        this.clock = clock;
    }

    LocalDate today() {
        return LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
    }

    /** One tool call, answered (refused = false) or turned away by a limit (refused = true). */
    public void record(long connectionId, long accountId, boolean refused) {
        Counts counts = pending.computeIfAbsent(new Key(connectionId, accountId, today()), k -> new Counts());
        if (refused) {
            counts.refused.incrementAndGet();
        } else {
            counts.calls.incrementAndGet();
            lastUsed.computeIfAbsent(connectionId, k -> new AtomicLong()).set(clock.instant().toEpochMilli());
        }
    }

    /** Answered calls the household has made today, across every replica (flushed) plus this one. */
    public int householdCallsToday(long accountId) {
        LocalDate day = today();
        int flushed = flushedTotals.get(accountId + "|" + day, k -> store.householdCallsOn(accountId, day));
        int local = pending.entrySet().stream()
                .filter(e -> e.getKey().accountId() == accountId && e.getKey().day().equals(day))
                .mapToInt(e -> e.getValue().calls.get())
                .sum();
        return flushed + local;
    }

    /** Not-yet-flushed calls for one connection today, so Settings is not a minute behind on this replica. */
    public int pendingCallsToday(long connectionId) {
        LocalDate day = today();
        return pending.entrySet().stream()
                .filter(e -> e.getKey().connectionId() == connectionId && e.getKey().day().equals(day))
                .mapToInt(e -> e.getValue().calls.get())
                .sum();
    }

    @Scheduled(fixedDelayString = "${app.ai-connect.usage-flush-interval:PT1M}",
            initialDelayString = "${app.ai-connect.usage-flush-interval:PT1M}")
    @RunsOnEveryReplica("each replica flushes ITS OWN in-memory counts; the writes are additive, so "
            + "replicas never overwrite each other, and a lock would strand every other replica's counts")
    public void flush() {
        LocalDate today = today();
        for (Map.Entry<Key, Counts> entry : pending.entrySet()) {
            Key key = entry.getKey();
            Counts counts = entry.getValue();
            // Take the counts by swapping them to zero, never by removing the entry: a call recorded
            // while this runs lands on the same object and is simply taken next time, instead of
            // being added to an entry this loop already removed (and lost).
            int calls = counts.calls.getAndSet(0);
            int refused = counts.refused.getAndSet(0);
            if (calls == 0 && refused == 0) {
                // A past day's entry that is drained can go; today's stays for the calls to come.
                if (key.day().isBefore(today)) pending.remove(key, counts);
                continue;
            }
            try {
                store.addUsage(key.connectionId(), key.accountId(), key.day(), calls, refused);
                flushedTotals.invalidate(key.accountId() + "|" + key.day());
            } catch (RuntimeException e) {
                // Put the counts back for the next flush rather than lose them to a DB blip.
                counts.calls.addAndGet(calls);
                counts.refused.addAndGet(refused);
                log.warn("AI usage flush failed; will retry: {}", e.toString());
                return;
            }
        }
        for (Map.Entry<Long, AtomicLong> entry : lastUsed.entrySet()) {
            long millis = entry.getValue().get();
            try {
                store.touchLastUsed(entry.getKey(), Instant.ofEpochMilli(millis));
                lastUsed.remove(entry.getKey(), entry.getValue());
            } catch (RuntimeException e) {
                log.warn("AI last-used flush failed; will retry: {}", e.toString());
                return;
            }
        }
    }

    /** A replica scaling in or redeploying hands its counts over before it goes. */
    @PreDestroy
    public void flushOnShutdown() {
        try {
            flush();
        } catch (RuntimeException e) {
            log.warn("AI usage flush on shutdown failed: {}", e.toString());
        }
    }
}
