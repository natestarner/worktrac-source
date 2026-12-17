package com.worktrac.backend.user;

import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneOffset;

/**
 * Ages out email_changes (V152) once a day. A row is useful for minutes (its code) or a week (its
 * "This wasn't me" link, {@link EmailChangeService#SECURE_LINK_LIFETIME}); after {@link #DAYS} it
 * is only a record of the addresses a login once had, which is not ours to keep. The audit trail of
 * the change itself is registration_events.
 */
@Component
public class EmailChangeRetention {

    private static final Logger log = LoggerFactory.getLogger(EmailChangeRetention.class);

    static final int DAYS = 30;

    private final JdbcTemplate jdbc;
    private final Clock clock;

    public EmailChangeRetention(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Scheduled(cron = "0 55 4 * * *", zone = "UTC")
    @SchedulerLock(name = "emailChangeRetention", lockAtLeastFor = "PT23H", lockAtMostFor = "PT23H30M")
    public void pruneDaily() {
        prune();
    }

    public int prune() {
        int removed = jdbc.update("DELETE FROM email_changes WHERE created_at < ?",
                LocalDateTime.ofInstant(clock.instant(), ZoneOffset.UTC).minusDays(DAYS));
        if (removed > 0) {
            log.info("Pruned {} email changes older than {} days", removed, DAYS);
        }
        return removed;
    }
}
