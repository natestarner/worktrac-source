package com.worktrac.backend.ratelimit;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.Bucket;
import java.time.Clock;
import java.time.Duration;
import org.springframework.stereotype.Component;

// Bounds the public shared-routine page (GET /api/shared/{code}, permitAll) and Add (Duet loop 2).
// The page: per IP first, so one noisy caller exhausts only its own bucket, then a global ceiling,
// PageViewRateLimiter's shape. The IP is a key in this in-memory cache and nothing else; it is
// never written anywhere. Add: per login, on top of the per-person routine quota.
//
// A link's preview (its words, read by the share-preview function, and its picture, read by whatever
// app is drawing the card): a global ceiling only, each apart from the page's. Those readers are
// servers that open links for a great many people from a few addresses, so a per-IP limit would turn
// real previews off, and one shared bucket would let them close the page itself. Over the limit a
// link still unfurls, as plain Huddle.
//
// Per replica, like every limiter here. Codes are 10 base62 characters (ShareCodes), so this is
// about load, not guessing. The per-IP number is RateLimitProperties' (raised locally); the rest
// are fixed: nobody opening links by hand comes near them.
@Component
public class SharedRoutineRateLimiter {

    public static final int VIEWS_GLOBAL_PER_HOUR = 10_000;
    public static final int PREVIEWS_GLOBAL_PER_HOUR = 10_000;
    public static final int PREVIEW_IMAGES_GLOBAL_PER_HOUR = 3_000;
    public static final int ADDS_PER_LOGIN_PER_HOUR = 30;

    private final ClockTimeMeter timeMeter;
    private final int viewsPerIpPer10Min;
    private final Bucket globalViews;
    private final Bucket globalPreviews;
    private final Bucket globalPreviewImages;
    private final Cache<String, Bucket> viewsByIp;
    private final Cache<Long, Bucket> addsByLogin;

    public SharedRoutineRateLimiter(Clock clock, RateLimitProperties properties) {
        this.timeMeter = new ClockTimeMeter(clock);
        this.viewsPerIpPer10Min = properties.getSharedRoutineViewsPerIpPer10Min();
        this.globalViews = bucket(VIEWS_GLOBAL_PER_HOUR, Duration.ofHours(1));
        this.globalPreviews = bucket(PREVIEWS_GLOBAL_PER_HOUR, Duration.ofHours(1));
        this.globalPreviewImages = bucket(PREVIEW_IMAGES_GLOBAL_PER_HOUR, Duration.ofHours(1));
        this.viewsByIp = Caffeine.newBuilder().expireAfterAccess(Duration.ofMinutes(10)).maximumSize(100_000).build();
        this.addsByLogin = Caffeine.newBuilder().expireAfterAccess(Duration.ofHours(1)).maximumSize(100_000).build();
    }

    public boolean tryView(String ipAddress) {
        Bucket perIp = viewsByIp.get(ipAddress == null ? "unknown" : ipAddress,
                key -> bucket(viewsPerIpPer10Min, Duration.ofMinutes(10)));
        return perIp.tryConsume(1) && globalViews.tryConsume(1);
    }

    public boolean tryPreview() {
        return globalPreviews.tryConsume(1);
    }

    public boolean tryPreviewImage() {
        return globalPreviewImages.tryConsume(1);
    }

    public boolean tryAdd(Long userId) {
        return addsByLogin.get(userId, key -> bucket(ADDS_PER_LOGIN_PER_HOUR, Duration.ofHours(1))).tryConsume(1);
    }

    private Bucket bucket(int capacity, Duration period) {
        return Bucket.builder()
                .withCustomTimePrecision(timeMeter)
                .addLimit(limit -> limit.capacity(capacity).refillGreedy(capacity, period))
                .build();
    }
}
