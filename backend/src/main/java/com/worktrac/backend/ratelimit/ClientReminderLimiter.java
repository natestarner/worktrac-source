package com.worktrac.backend.ratelimit;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.Bucket;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;

// How often a trainer's account may message one client (reminder.ClientReminderService). Per CLIENT,
// not per trainer: what it protects is the person receiving them, so a trainer and an assistant share it.
//
//   reminder         one every 20 hours. Not 24: a trainer who sends them each morning would
//                    otherwise be refused for being ten minutes earlier than yesterday.
//   routine assigned one an hour. Building a program is several copies in a row, and one "you have a
//                    new routine" says it.
//
// In memory, so it applies per replica and a restart forgets it, like the other per-identity buckets
// here (docs/architecture/scaling.md). The worst case is a second reminder on the day of a deploy.
@Component
public class ClientReminderLimiter {

    static final Duration REMINDER_EVERY = Duration.ofHours(20);
    static final Duration ASSIGNED_EVERY = Duration.ofHours(1);

    private final ClockTimeMeter timeMeter;
    private final Cache<Long, Bucket> reminders;
    private final Cache<Long, Bucket> assigned;

    public ClientReminderLimiter(Clock clock) {
        this.timeMeter = new ClockTimeMeter(clock);
        this.reminders = Caffeine.newBuilder().expireAfterAccess(REMINDER_EVERY).build();
        this.assigned = Caffeine.newBuilder().expireAfterAccess(ASSIGNED_EVERY).build();
    }

    public boolean tryReminder(Long personId) {
        return bucket(reminders, personId, REMINDER_EVERY).tryConsume(1);
    }

    /** The reminder was never recorded (its transaction rolled back), so it must not use up the day. */
    public void giveBackReminder(Long personId) {
        bucket(reminders, personId, REMINDER_EVERY).addTokens(1);
    }

    public boolean tryAssigned(Long personId) {
        return bucket(assigned, personId, ASSIGNED_EVERY).tryConsume(1);
    }

    public void giveBackAssigned(Long personId) {
        bucket(assigned, personId, ASSIGNED_EVERY).addTokens(1);
    }

    private Bucket bucket(Cache<Long, Bucket> buckets, Long personId, Duration every) {
        return buckets.get(personId, key -> Bucket.builder()
                .withCustomTimePrecision(timeMeter)
                .addLimit(limit -> limit.capacity(1).refillIntervally(1, every))
                .build());
    }
}
