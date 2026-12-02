package com.worktrac.backend.ratelimit;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.Bucket;
import java.time.Clock;
import java.time.Duration;
import org.springframework.stereotype.Component;

// The AI connector's in-memory limits, siblings of ImportRateLimiter in shape:
//
//   - tool calls per HOUSEHOLD per minute. Protects this replica's CPU, so per replica on purpose
//     (docs/architecture/scaling.md, "Rate limits stay per replica"). The DAILY limit is not here:
//     it must hold across replicas, so AiUsageMeter answers it from the database.
//   - client registrations per IP per hour (POST /oauth/register), and sign-in requests per IP AND
//     per client_id per hour (GET /oauth/authorize): the two unauthenticated endpoints that write a
//     row. The IP comes from ClientIpResolver, never getRemoteAddr(). Per client as well as per IP
//     because one registered client_id can be driven from any number of addresses.
//
//   /oauth/token and /oauth/revoke are deliberately NOT limited here. Their callers are the AI
//   providers' own servers, so one IP stands for every Huddle household using that app, and a
//   per-IP limit would throttle all of them at once. Neither writes anything for an unknown code or
//   token (an indexed lookup that finds nothing), and a real one is single-use.
//
// Every map evicts on idle and is size-capped, so none grows without bound.
@Component
public class AiConnectRateLimiter {

    private final ClockTimeMeter timeMeter;
    private final Cache<Long, Bucket> perHouseholdMinute = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofMinutes(10)).maximumSize(100_000).build();
    private final Cache<String, Bucket> registrationsPerIp = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofHours(1)).maximumSize(100_000).build();
    private final Cache<String, Bucket> authorizationsPerIp = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofHours(1)).maximumSize(100_000).build();
    private final Cache<String, Bucket> authorizationsPerClient = Caffeine.newBuilder()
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
        return hourly(registrationsPerIp, ip, perHour).tryConsume(1);
    }

    /** One sign-in request. The IP first, so one noisy address spends only its own bucket. */
    public boolean tryConsumeAuthorization(String ip, String clientId, int perIpPerHour, int perClientPerHour) {
        return hourly(authorizationsPerIp, ip, perIpPerHour).tryConsume(1)
                && hourly(authorizationsPerClient, clientId, perClientPerHour).tryConsume(1);
    }

    private Bucket hourly(Cache<String, Bucket> buckets, String key, int perHour) {
        return buckets.get(key == null ? "unknown" : key, k -> Bucket.builder()
                .withCustomTimePrecision(timeMeter)
                .addLimit(limit -> limit.capacity(perHour).refillGreedy(perHour, Duration.ofHours(1)))
                .build());
    }
}
