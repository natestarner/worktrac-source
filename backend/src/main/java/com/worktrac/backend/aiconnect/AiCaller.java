package com.worktrac.backend.aiconnect;

import com.worktrac.backend.membership.AccountAccess;
import java.time.DateTimeException;
import java.time.ZoneId;
import java.time.ZoneOffset;

/**
 * Who is calling /mcp: the connection (its id, household, login, time zone) and that login's
 * AccountAccess, resolved FRESH for this request by {@link AiCallerFilter}.
 *
 * <p>Every tool reads people through {@code access}, so the app's own guards (visibility, the
 * Free-history window, coach-only check-ins) apply unchanged; {@link AiSharing} narrows that to the
 * people this connection was allowed and the login can still log for.
 */
public record AiCaller(AiConnectStore.ConnectionRow connection, AccountAccess access) {

    /** Request attribute the filter sets and the MCP transport copies into the tool's context. */
    public static final String ATTRIBUTE = "huddle.aiCaller";

    public long connectionId() {
        return connection.id();
    }

    public long accountId() {
        return connection.accountId();
    }

    public ZoneId zone() {
        try {
            return ZoneId.of(connection.timeZone());
        } catch (DateTimeException | NullPointerException e) {
            return ZoneOffset.UTC;
        }
    }
}
