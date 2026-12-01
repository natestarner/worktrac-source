package com.worktrac.backend.ratelimit;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.Bucket;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;

// Bounds the anonymous page-count beacon (PageViewController). Per IP first, so one noisy caller
// exhausts only its own bucket, then a global ceiling. The IP is a key in this in-memory cache and
// nothing else: it is never written anywhere.
//
// Fixed numbers rather than RateLimitProperties: a person opening pages never comes near 300 an
// hour, and there is no environment where these should differ.
@Component
public class PageViewRateLimiter {

    public static final int PER_IP_PER_HOUR = 300;
    public static final int GLOBAL_PER_HOUR = 50_000;

    private final ClockTimeMeter timeMeter;
    private final Bucket globalBucket;
    private final Cache<String, Bucket> perIpBuckets;

    public PageViewRateLimiter(Clock clock) {
        this.timeMeter = new ClockTimeMeter(clock);
        this.globalBucket = newBucket(GLOBAL_PER_HOUR);
        this.perIpBuckets = Caffeine.newBuilder()
                .expireAfterAccess(Duration.ofHours(1))
                .maximumSize(100_000)
                .build();
    }

    public boolean tryConsume(String ipAddress) {
        Bucket perIp = perIpBuckets.get(ipAddress == null ? "unknown" : ipAddress,
                key -> newBucket(PER_IP_PER_HOUR));
        return perIp.tryConsume(1) && globalBucket.tryConsume(1);
    }

    private Bucket newBucket(int perHour) {
        return Bucket.builder()
                .withCustomTimePrecision(timeMeter)
                .addLimit(limit -> limit.capacity(perHour).refillGreedy(perHour, Duration.ofHours(1)))
                .build();
    }
}
