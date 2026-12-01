package com.worktrac.backend.admin;

import java.time.Instant;
import java.util.List;

/**
 * The Errors tab: server-side failures requests were answered with (V113), grouped and one by one.
 * No stack traces -- the container log holds those, found by {@code correlationId}.
 */
public record AdminErrorsDto(
        long last24Hours,
        long last7Days,
        long last30Days,
        /** At most this many rows are kept per minute per replica, so a flood shows as this ceiling. */
        int perMinuteCap,
        List<Group> groups,
        List<Occurrence> recent) {

    /** Every error of one kind, from one endpoint, of one exception type. */
    public record Group(
            String kind,
            String method,
            String route,
            String exceptionClass,
            long total,
            long last24Hours,
            long last7Days,
            Instant firstSeen,
            Instant lastSeen,
            int latestStatus,
            String latestMessage) {
    }

    public record Occurrence(
            long id,
            Instant occurredAt,
            String kind,
            int status,
            String method,
            String route,
            String exceptionClass,
            String message,
            /** Finds this request's full trail in the container logs (docs/azure-read-only-access.md). */
            String correlationId,
            String clientBuild,
            /** The signed-in login's email, or null for a request with none (or one since deleted). */
            String userEmail) {
    }
}
