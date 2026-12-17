package com.worktrac.backend.ratelimit;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.Bucket;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;

// Requests to change a login's email (user.EmailChangeService). Per LOGIN: the route is signed in
// and asks for the current password first, so there is a stable identity to bucket on that an
// attacker cannot rotate. The global email cap (GlobalEmailCap) still applies to every send on top.
//
// In memory, so it applies per replica, like the other per-identity buckets here
// (docs/architecture/scaling.md says why that is acceptable). Caffeine evicts on idle.
@Component
public class EmailChangeLimiter {

    private final RateLimitProperties properties;
    private final ClockTimeMeter timeMeter;
    private final Cache<Long, Bucket> perUserBuckets;

    public EmailChangeLimiter(RateLimitProperties properties, Clock clock) {
        this.properties = properties;
        this.timeMeter = new ClockTimeMeter(clock);
        this.perUserBuckets = Caffeine.newBuilder()
                .expireAfterAccess(Duration.ofHours(1))
                .build();
    }

    public boolean tryConsume(Long userId) {
        Bucket bucket = perUserBuckets.get(userId, key -> {
            int perHour = properties.getEmailChangePerUserPerHour();
            return Bucket.builder()
                    .withCustomTimePrecision(timeMeter)
                    .addLimit(limit -> limit.capacity(perHour).refillGreedy(perHour, Duration.ofHours(1)))
                    .build();
        });
        return bucket.tryConsume(1);
    }
}
