package com.worktrac.backend.admin;

import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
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
 *       not a row;</li>
 *   <li>{@code registration_events} (an email address and an IP per row) after
 *       {@code app.retention.registration-events-days}, 90 -- what the privacy policy promises (Duet
 *       loop 3, P4). Its readers look back 30 days at most (admin Activity), so nothing they show
 *       changes.</li>
 * </ul>
 */
@Component
public class UsageDataRetention {

    private static final Logger log = LoggerFactory.getLogger(UsageDataRetention.class);

    static final int ACTIVITY_DAYS = 400;
    static final int ERROR_DAYS = 30;

    // Rows per DELETE. The first run on an environment that has kept everything since V44 removes
    // months of rows at once, and one unbounded DELETE holds its locks (and the Basic tier's log)
    // for all of them; batches let other writes in between.
    static final int REGISTRATION_EVENTS_BATCH = 5000;

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final int registrationEventsDays;

    public UsageDataRetention(JdbcTemplate jdbc, Clock clock,
                              @Value("${app.retention.registration-events-days:90}") int registrationEventsDays) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.registrationEventsDays = registrationEventsDays;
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
        LocalDateTime signUpCutoff = LocalDateTime.ofInstant(clock.instant(), ZoneOffset.UTC)
                .minusDays(registrationEventsDays);
        int signUps = 0;
        int batch;
        do {
            batch = jdbc.update("DELETE TOP (" + REGISTRATION_EVENTS_BATCH + ") FROM registration_events "
                    + "WHERE created_at < ?", signUpCutoff);
            signUps += batch;
        } while (batch == REGISTRATION_EVENTS_BATCH);
        if (activity + pages + errors + signUps > 0) {
            log.info("Pruned {} login activity days, {} page count rows, {} server errors, {} sign-up and email records",
                    activity, pages, errors, signUps);
        }
    }
}
