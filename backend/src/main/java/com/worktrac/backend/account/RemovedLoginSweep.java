package com.worktrac.backend.account;

import com.worktrac.backend.user.UserRepository;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Nightly: deletes every login no household has and no invitation is waiting for (Duet loop 3, P3).
 *
 * <p>Revoke already deletes the login at once; this catches the rest. A login kept for an
 * invitation that then expired, and every login removed before this existed (its first run is the
 * one-off backfill). Each login is its own transaction, so one failure skips one login, never the
 * night.
 */
@Component
public class RemovedLoginSweep {

    private static final Logger log = LoggerFactory.getLogger(RemovedLoginSweep.class);

    private final UserRepository userRepository;
    private final LoginDeletionService loginDeletion;

    public RemovedLoginSweep(UserRepository userRepository, LoginDeletionService loginDeletion) {
        this.userRepository = userRepository;
        this.loginDeletion = loginDeletion;
    }

    @Scheduled(cron = "0 15 5 * * *", zone = "UTC")
    @SchedulerLock(name = "removedLoginSweep", lockAtLeastFor = "PT23H", lockAtMostFor = "PT23H30M")
    public void sweep() {
        if (!loginDeletion.enabled()) return;
        int deleted = 0;
        for (Long userId : userRepository.findIdsWithNoMemberships()) {
            try {
                if (loginDeletion.deleteIfRemoved(userId)) deleted++;
            } catch (RuntimeException e) {
                log.warn("Couldn't delete removed login {}: {}", userId, e.toString());
            }
        }
        if (deleted > 0) log.info("Deleted {} removed login(s)", deleted);
    }
}
