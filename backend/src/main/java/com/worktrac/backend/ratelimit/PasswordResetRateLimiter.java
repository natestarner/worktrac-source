package com.worktrac.backend.ratelimit;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.Bucket;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;

// Password-reset codes per submitted ADDRESS, from anywhere: an hourly and a daily allowance, both of
// which must have room. The same shape as LoginRateLimiter's per-email bucket. The per-IP bucket and
// the global email cap (RegistrationRateLimiter) still apply on top.
//
// In memory, so it applies per replica, like the other per-identity buckets here
// (docs/architecture/scaling.md, "Rate limits stay per replica, on purpose").
@Component
public class PasswordResetRateLimiter {

    // Keyed on a string anyone can submit, so the map needs a ceiling as well as an idle expiry.
    private static final int MAX_ADDRESSES = 50_000;

    private final RateLimitProperties properties;
    private final ClockTimeMeter timeMeter;
    private final Cache<String, Bucket> perEmailBuckets;

    public PasswordResetRateLimiter(RateLimitProperties properties, Clock clock) {
        this.properties = properties;
        this.timeMeter = new ClockTimeMeter(clock);
        // A day, not the hour the other limiters use: an entry dropped sooner would hand the address
        // a fresh daily allowance.
        this.perEmailBuckets = Caffeine.newBuilder()
                .expireAfterAccess(Duration.ofDays(1))
                .maximumSize(MAX_ADDRESSES)
                .build();
    }

    /**
     * ⚠️ <b>Call this for every submitted address, including one with no account</b>, and pass it
     * normalised the way the lookup is. Skipping unknown addresses would let a caller tell which ones
     * have an account by which ones are eventually refused.
     */
    public boolean tryConsumePerEmail(String email) {
        return perEmailBuckets.get(email, key -> newBucket()).tryConsume(1);
    }

    private Bucket newBucket() {
        int perHour = properties.getPasswordResetPerEmailPerHour();
        int perDay = properties.getPasswordResetPerEmailPerDay();
        return Bucket.builder()
                .withCustomTimePrecision(timeMeter)
                .addLimit(limit -> limit.capacity(perHour).refillGreedy(perHour, Duration.ofHours(1)))
                .addLimit(limit -> limit.capacity(perDay).refillGreedy(perDay, Duration.ofDays(1)))
                .build();
    }
}
