package com.worktrac.backend.aiconnect;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Keeps the AI connector's tables small, hourly, on one replica (ShedLock).
 *
 * <p>What is removed automatically, and when -- nothing here is something a person chose to keep:
 * <ul>
 *   <li>connections whose login has left the household are marked ended (their calls were already
 *       refused);</li>
 *   <li>sign-in requests and their one-time codes: a day after they were made (they work for 10
 *       minutes and 60 seconds);</li>
 *   <li>client registrations nobody connected through: after a day (Claude registers a new one for
 *       every fresh connection);</li>
 *   <li>refresh tokens: 30 days after they expired or were used;</li>
 *   <li>connections that ENDED (disconnected, signed out, misused): 90 days after they ended, with
 *       their grants and usage counts;</li>
 *   <li>usage counts: after 400 days, like the admin usage records.</li>
 * </ul>
 * A live connection is never removed by this job; only Disconnect, a password change, removing the
 * login or deleting the household ends one.
 */
@Component
public class AiConnectCleanup {

    private static final Logger log = LoggerFactory.getLogger(AiConnectCleanup.class);

    private final AiConnectStore store;
    private final Clock clock;

    public AiConnectCleanup(AiConnectStore store, Clock clock) {
        this.store = store;
        this.clock = clock;
    }

    @Scheduled(cron = "0 17 * * * *", zone = "UTC")
    @SchedulerLock(name = "aiConnectCleanup", lockAtLeastFor = "PT50M", lockAtMostFor = "PT55M")
    public void run() {
        Instant now = clock.instant();
        int orphaned = store.revokeConnectionsWithoutMembership(now);
        int requests = store.deleteRequestsCreatedBefore(now.minus(Duration.ofDays(1)));
        int clients = store.deleteUnusedClientsCreatedBefore(now.minus(Duration.ofDays(1)));
        int tokens = store.deleteRefreshTokensExpiredBefore(now.minus(Duration.ofDays(30)));
        int connections = store.deleteConnectionsRevokedBefore(now.minus(Duration.ofDays(90)));
        int usage = store.deleteUsageBefore(LocalDate.ofInstant(now, ZoneOffset.UTC).minusDays(400));
        if (orphaned + requests + clients + tokens + connections + usage > 0) {
            log.info("AI connector clean-up: loginRemoved={} requests={} clients={} tokens={} connections={} "
                    + "usageRows={}", orphaned, requests, clients, tokens, connections, usage);
        }
    }
}
