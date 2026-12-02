package com.worktrac.backend.ratelimit;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.Bucket;
import java.time.Clock;
import java.time.Duration;
import org.springframework.stereotype.Component;

// The AI connector's two in-memory limits, siblings of ImportRateLimiter in shape:
//
//   - tool calls per HOUSEHOLD per minute. Protects this replica's CPU, so per replica on purpose
//     (docs/architecture/scaling.md, "Rate limits stay per replica"). The DAILY limit is not here:
//     it must hold across replicas, so AiUsageMeter answers it from the database.
//   - client registrations per IP per hour, on the one unauthenticated endpoint that writes a row
//     (POST /oauth/register). The IP comes from ClientIpResolver, never getRemoteAddr().
//
// Both evict on idle, so neither map grows without bound.
@Component
public class AiConnectRateLimiter {

    private final ClockTimeMeter timeMeter;
    private final Cache<Long, Bucket> perHouseholdMinute = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofMinutes(10)).maximumSize(100_000).build();
    private final Cache<String, Bucket> registrationsPerIp = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofHours(1)).maximumSize(100_000).build();

    public AiConnectRateLimiter(Clock clock) {
        this.timeMeter = new ClockTimeMeter(clock);
    }

    public boolean tryConsumeToolCall(long accountId, int perMinute) {
        return perHouseholdMinute.get(accountId, key -> Bucket.builder()
                .withCustomTimePrecision(timeMeter)
                .addLimit(limit -> limit.capacity(perMinute).refillGreedy(perMinute, Duration.ofMinutes(1)))
                .build()).tryConsume(1);
    }

    public boolean tryConsumeRegistration(String ip, int perHour) {
        return registrationsPerIp.get(ip == null ? "unknown" : ip, key -> Bucket.builder()
                .withCustomTimePrecision(timeMeter)
                .addLimit(limit -> limit.capacity(perHour).refillGreedy(perHour, Duration.ofHours(1)))
                .build()).tryConsume(1);
    }
}
