package com.worktrac.backend.ratelimit;

import static org.assertj.core.api.Assertions.assertThat;

import com.worktrac.backend.support.MutableClock;
import java.time.Duration;
import org.junit.jupiter.api.Test;

class VideoLookupRateLimiterTest {

    private final MutableClock clock = new MutableClock();
    private final VideoLookupRateLimiter limiter = new VideoLookupRateLimiter(clock);

    private int allowed(long userId, int tries) {
        int count = 0;
        for (int i = 0; i < tries; i++) {
            count += limiter.tryLookUp(userId) ? 1 : 0;
        }
        return count;
    }

    @Test
    void oneLoginCannotUseUpAnothers() {
        assertThat(allowed(1, 200)).isEqualTo(VideoLookupRateLimiter.PER_LOGIN_PER_HOUR);
        assertThat(allowed(2, 1)).isEqualTo(1);
        clock.advance(Duration.ofHours(1));
        assertThat(allowed(1, 200)).isEqualTo(VideoLookupRateLimiter.PER_LOGIN_PER_HOUR);
    }

    @Test
    void theWholeServerHasACeiling() {
        int all = 0;
        for (long login = 1; login <= 40; login++) {
            all += allowed(login, VideoLookupRateLimiter.PER_LOGIN_PER_HOUR);
        }
        assertThat(all).isEqualTo(VideoLookupRateLimiter.GLOBAL_PER_HOUR);
    }
}
