package com.worktrac.backend.ratelimit;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

// GET /oauth/authorize's two caps (AiConnectFlowTest proves the endpoint uses them). One address
// spending its bucket must not cost another address, and one app's must not cost another app's.
class AiConnectRateLimiterTest {

    private final AiConnectRateLimiter limiter =
            new AiConnectRateLimiter(Clock.fixed(Instant.parse("2026-12-01T12:00:00Z"), ZoneOffset.UTC));

    @Test
    void oneAddressIsCappedAcrossEveryAppItUses() {
        assertThat(limiter.tryConsumeAuthorization("203.0.113.1", "app-a", 2, 100)).isTrue();
        assertThat(limiter.tryConsumeAuthorization("203.0.113.1", "app-b", 2, 100)).isTrue();
        assertThat(limiter.tryConsumeAuthorization("203.0.113.1", "app-c", 2, 100)).isFalse();
        assertThat(limiter.tryConsumeAuthorization("203.0.113.2", "app-c", 2, 100)).isTrue();
    }

    @Test
    void oneAppIsCappedAcrossEveryAddressUsingIt() {
        assertThat(limiter.tryConsumeAuthorization("203.0.113.1", "app-a", 100, 2)).isTrue();
        assertThat(limiter.tryConsumeAuthorization("203.0.113.2", "app-a", 100, 2)).isTrue();
        assertThat(limiter.tryConsumeAuthorization("203.0.113.3", "app-a", 100, 2)).isFalse();
        assertThat(limiter.tryConsumeAuthorization("203.0.113.3", "app-b", 100, 2)).isTrue();
    }

    @Test
    void signInRequestsAndRegistrationsAreSeparateBuckets() {
        assertThat(limiter.tryConsumeAuthorization("203.0.113.1", "app-a", 1, 100)).isTrue();
        assertThat(limiter.tryConsumeRegistration("203.0.113.1", 1)).isTrue();
    }
}
