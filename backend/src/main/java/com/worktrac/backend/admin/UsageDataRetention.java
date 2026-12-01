package com.worktrac.backend.admin;

import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;

/**
 * Ages out the admin portal's own records, once a day:
 * <ul>
 *   <li>{@code login_activity_days} after {@link #ACTIVITY_DAYS} -- the portal reads 30 days back
 *       plus "last seen", and a year and a bit keeps "last seen" meaningful for a household back
 *       after a season off without the table becoming a permanent record of everyone's days;</li>
 *   <li>{@code page_view_days} after the same, so a year-on-year comparison is possible;</li>
 *   <li>{@code server_errors} after {@link #ERROR_DAYS} -- an error worth keeping longer is an issue,
 *       not a row.</li>
 * </ul>
 */
@Component
public class UsageDataRetention {

    private static final Logger log = LoggerFactory.getLogger(UsageDataRetention.class);

    static final int ACTIVITY_DAYS = 400;
    static final int ERROR_DAYS = 30;

    private final JdbcTemplate jdbc;
    private final Clock clock;

    public UsageDataRetention(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Scheduled(cron = "0 45 4 * * *", zone = "UTC")
    @SchedulerLock(name = "usageDataRetention", lockAtLeastFor = "PT23H", lockAtMostFor = "PT23H30M")
    public void pruneDaily() {
        prune();
    }

    public void prune() {
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        LocalDate dayCutoff = today.minusDays(ACTIVITY_DAYS);
        int activity = jdbc.update("DELETE FROM login_activity_days WHERE activity_date < ?", dayCutoff);
        int pages = jdbc.update("DELETE FROM page_view_days WHERE view_date < ?", dayCutoff);
        int errors = jdbc.update("DELETE FROM server_errors WHERE occurred_at < ?",
                LocalDateTime.ofInstant(clock.instant(), ZoneOffset.UTC).minusDays(ERROR_DAYS));
        if (activity + pages + errors > 0) {
            log.info("Pruned {} login activity days, {} page count rows, {} server errors",
                    activity, pages, errors);
        }
    }
}
