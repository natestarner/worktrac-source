package com.worktrac.backend.exercise;

import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Once a day, asks YouTube whether each video can still be embedded, the library's and those on households' own
 * exercises, and hides the ones
 * that cannot ({@code exercise_videos.status}, V94). A creator deleting a video, making it private
 * or turning embedding off would otherwise leave a play button that opens YouTube's error screen.
 *
 * <ul>
 *   <li><b>Only a definite answer changes anything.</b> UNKNOWN (a timeout, a 5xx, a rate limit)
 *       leaves the row as it was, so a YouTube outage cannot hide every video.</li>
 *   <li><b>It flips both ways.</b> A video that comes back is shown again the next day.</li>
 *   <li><b>It never deletes.</b> An unavailable row stays, so it can be replaced by a migration
 *       and the history of what was linked is kept.</li>
 * </ul>
 *
 * <p>Each video is asked about once however many exercises have it: a creator's is on every copy of their routine.
 *
 * <p>Daily is plenty: the catalogue changes when a migration ships, and a dead video costs a
 * person one tap on YouTube's own error screen. One replica per day (SchedulingConfig).
 */
@Component
public class ExerciseVideoChecker {

    private static final Logger log = LoggerFactory.getLogger(ExerciseVideoChecker.class);

    public record Summary(int available, int unavailable, int unknown, int changed) {
    }

    private final ExerciseVideoRepository videos;
    private final VideoAvailabilityProbe probe;
    private final Clock clock;
    private final boolean enabled;

    public ExerciseVideoChecker(ExerciseVideoRepository videos, VideoAvailabilityProbe probe, Clock clock,
                                @Value("${app.videos.check-enabled:true}") boolean enabled) {
        this.videos = videos;
        this.probe = probe;
        this.clock = clock;
        this.enabled = enabled;
    }

    // lockAtMostFor must be >= lockAtLeastFor, or ShedLock throws on every run and the job never
    // happens -- which it did, daily, from at least 2026-11-10 (EveryScheduledJobIsLockedTest now
    // checks every lock). 23h30m frees a crashed run's lock before the next day's tick.
    @Scheduled(cron = "0 30 4 * * *", zone = "UTC")
    @SchedulerLock(name = "exerciseVideoChecker", lockAtLeastFor = "PT23H", lockAtMostFor = "PT23H30M")
    public void checkDaily() {
        if (enabled) {
            checkAll();
        }
    }

    /** One pass over every video. Public so tests (and an operator) can run it directly. */
    public Summary checkAll() {
        int available = 0;
        int unavailable = 0;
        int unknown = 0;
        int changed = 0;
        Map<String, List<ExerciseVideoRepository.VideoRow>> byVideo = videos.allForCheck().stream()
                .collect(Collectors.groupingBy(ExerciseVideoRepository.VideoRow::videoId, LinkedHashMap::new, Collectors.toList()));
        for (Map.Entry<String, List<ExerciseVideoRepository.VideoRow>> video : byVideo.entrySet()) {
            VideoAvailabilityProbe.Availability answer = probe.check(video.getKey());
            if (answer == VideoAvailabilityProbe.Availability.UNKNOWN) {
                unknown++;
                continue;
            }
            String status = answer == VideoAvailabilityProbe.Availability.AVAILABLE ? "active" : "unavailable";
            if (status.equals("active")) {
                available++;
            } else {
                unavailable++;
            }
            Instant now = clock.instant();
            for (ExerciseVideoRepository.VideoRow row : video.getValue()) {
                if (!status.equals(row.status())) {
                    changed++;
                    log.info("Exercise video {} for {} is now {}", row.videoId(),
                            row.libraryName() == null ? "a household's own exercise" : "\"" + row.libraryName() + "\"", status);
                }
                videos.markChecked(row.id(), row.videoId(), status, now);
            }
        }
        if (available + unavailable + unknown > 0) {
            log.info("Exercise videos checked: {} available, {} unavailable, {} no answer, {} changed",
                    available, unavailable, unknown, changed);
        }
        return new Summary(available, unavailable, unknown, changed);
    }
}
