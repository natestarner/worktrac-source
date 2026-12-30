package com.worktrac.backend.ratelimit;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.Bucket;
import java.time.Clock;
import java.time.Duration;
import org.springframework.stereotype.Component;

// Bounds how often Huddle asks YouTube about a link somebody pasted for an exercise of theirs (OwnExerciseVideos). Per
// login, so one person trying link after link can't use up everyone's; and a ceiling for the whole server, so Huddle
// never asks YouTube in a rush. Per replica, like every limiter here. The daily checker doesn't come through here.
@Component
public class VideoLookupRateLimiter {

    // Adding a video asks twice: once to try it, once to save it.
    public static final int PER_LOGIN_PER_HOUR = 120;
    public static final int GLOBAL_PER_HOUR = 3_000;

    private final ClockTimeMeter timeMeter;
    private final Bucket global;
    private final Cache<Long, Bucket> byLogin;

    public VideoLookupRateLimiter(Clock clock) {
        this.timeMeter = new ClockTimeMeter(clock);
        this.global = bucket(GLOBAL_PER_HOUR);
        this.byLogin = Caffeine.newBuilder().expireAfterAccess(Duration.ofHours(1)).maximumSize(100_000).build();
    }

    public boolean tryLookUp(Long userId) {
        return byLogin.get(userId, key -> bucket(PER_LOGIN_PER_HOUR)).tryConsume(1) && global.tryConsume(1);
    }

    private Bucket bucket(int perHour) {
        return Bucket.builder()
                .withCustomTimePrecision(timeMeter)
                .addLimit(limit -> limit.capacity(perHour).refillGreedy(perHour, Duration.ofHours(1)))
                .build();
    }
}
