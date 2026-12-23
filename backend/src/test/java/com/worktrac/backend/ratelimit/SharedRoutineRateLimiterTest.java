package com.worktrac.backend.ratelimit;

import static org.assertj.core.api.Assertions.assertThat;

import com.worktrac.backend.support.MutableClock;
import java.time.Duration;
import org.junit.jupiter.api.Test;

// The public shared-routine page and Add (Duet loop 2). One address spending its opens must not cost
// another address; Add is per login; both refill with time.
class SharedRoutineRateLimiterTest {

    private final MutableClock clock = new MutableClock();

    private SharedRoutineRateLimiter limiter(int perIp) {
        RateLimitProperties properties = new RateLimitProperties();
        properties.setSharedRoutineViewsPerIpPer10Min(perIp);
        return new SharedRoutineRateLimiter(clock, properties);
    }

    @Test
    void oneAddressIsCappedAndAnotherIsNot() {
        SharedRoutineRateLimiter limiter = limiter(3);
        for (int i = 0; i < 3; i++) {
            assertThat(limiter.tryView("203.0.113.1")).isTrue();
        }
        assertThat(limiter.tryView("203.0.113.1")).isFalse();
        assertThat(limiter.tryView("203.0.113.2")).isTrue();
    }

    @Test
    void opensComeBackWithTime() {
        SharedRoutineRateLimiter limiter = limiter(2);
        assertThat(limiter.tryView("203.0.113.1")).isTrue();
        assertThat(limiter.tryView("203.0.113.1")).isTrue();
        assertThat(limiter.tryView("203.0.113.1")).isFalse();
        clock.advance(Duration.ofMinutes(10));
        assertThat(limiter.tryView("203.0.113.1")).isTrue();
    }

    @Test
    void theDefaultIsSixtyAnOpenWithNoAddressIsCountedToo() {
        SharedRoutineRateLimiter limiter = new SharedRoutineRateLimiter(clock, new RateLimitProperties());
        for (int i = 0; i < 60; i++) {
            assertThat(limiter.tryView(null)).isTrue();
        }
        assertThat(limiter.tryView(null)).isFalse();
    }

    @Test
    void addIsPerLogin() {
        SharedRoutineRateLimiter limiter = limiter(60);
        for (int i = 0; i < SharedRoutineRateLimiter.ADDS_PER_LOGIN_PER_HOUR; i++) {
            assertThat(limiter.tryAdd(1L)).isTrue();
        }
        assertThat(limiter.tryAdd(1L)).isFalse();
        assertThat(limiter.tryAdd(2L)).isTrue();
    }

    // A link preview's readers come from a few addresses and must never close the page itself.
    @Test
    void previewsHaveTheirOwnCeilings() {
        SharedRoutineRateLimiter limiter = limiter(60);
        for (int i = 0; i < SharedRoutineRateLimiter.PREVIEW_IMAGES_GLOBAL_PER_HOUR; i++) {
            assertThat(limiter.tryPreviewImage()).isTrue();
        }
        assertThat(limiter.tryPreviewImage()).isFalse();
        assertThat(limiter.tryPreview()).isTrue();
        assertThat(limiter.tryView("203.0.113.1")).isTrue();
    }
}
