package com.worktrac.backend.cover;

import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Deletes, once a day, the photos nothing shows any more: replaced, taken off, or left by an upload that didn't
 * finish, once the last copy that had one has moved on too. One uploaded in the last day is left alone, because
 * it may be on its way to its routine.
 */
@Component
public class UnusedPhotos {

    private static final Logger log = LoggerFactory.getLogger(UnusedPhotos.class);

    private final CreatorPhotoRepository photos;
    private final PhotoStore store;
    private final Clock clock;

    public UnusedPhotos(CreatorPhotoRepository photos, PhotoStore store, Clock clock) {
        this.photos = photos;
        this.store = store;
        this.clock = clock;
    }

    @Scheduled(cron = "0 5 5 * * *", zone = "UTC")
    @SchedulerLock(name = "unusedPhotos", lockAtLeastFor = "PT23H", lockAtMostFor = "PT23H30M")
    public void deleteDaily() {
        delete();
    }

    public int delete() {
        int deleted = 0;
        for (UUID id : photos.findUnusedSince(clock.instant().minus(Duration.ofDays(1)))) {
            try {
                // The row first: the database refuses it for a photo that has just come back into use.
                photos.deleteById(id);
                store.delete(Covers.largeFile(id));
                store.delete(Covers.smallFile(id));
                deleted++;
            } catch (RuntimeException e) {
                log.warn("Couldn't delete unused photo {}", id, e);
            }
        }
        if (deleted > 0) {
            log.info("Deleted {} photos nothing uses", deleted);
        }
        return deleted;
    }
}
