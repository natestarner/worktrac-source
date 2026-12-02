package com.worktrac.backend.aiconnect;

import com.worktrac.backend.billing.PlanFeature;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.ratelimit.AiConnectRateLimiter;
import io.modelcontextprotocol.common.McpTransportContext;
import io.modelcontextprotocol.spec.McpSchema.CallToolResult;
import java.time.Clock;
import java.util.Map;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * What every tool call passes through, in this order: the switch, the plan, the limits, then the
 * tool -- with its usage counted and one log line written.
 *
 * <p>⚠️ Refusals are tool RESULTS (isError, a plain sentence the AI passes on), never HTTP errors.
 * A 401 would make the AI app ask the person to sign in again over something signing in cannot fix
 * (a lapsed plan, a busy minute); a 5xx would read as Huddle being broken. Wording follows the
 * directories' rules: no upgrade pitch inside an AI app (ChatGPT forbids it), just what happened.
 *
 * <p>Limits, and why each sits where it does (docs/architecture/ai-connector.md, "Usage limits"):
 * <ul>
 *   <li>per household per minute -- in memory, PER REPLICA on purpose: it protects this replica's
 *       CPU, like every other limiter here (docs/architecture/scaling.md);</li>
 *   <li>per household per day -- from the shared database counts, so it holds across replicas;</li>
 *   <li>tool calls running at once on this replica, for everyone together -- sized so that replicas
 *       x this stays well inside what the Basic-tier database can run at once.</li>
 * </ul>
 */
@Component
public class AiToolGuard {

    private static final Logger log = LoggerFactory.getLogger(AiToolGuard.class);

    static final String PAUSED = "AI connections to Huddle are paused right now. Please try again later.";
    static final String NO_PLAN = "This Huddle household's plan doesn't include AI connections.";
    static final String MINUTE_LIMIT = "This household has reached its Huddle AI limit for now. Try again in a minute.";
    static final String DAY_LIMIT = "This household has reached today's Huddle AI limit. It resets at midnight UTC.";
    static final String BUSY = "Huddle is busy right now. Try again in a moment.";
    static final String UNAVAILABLE = "Huddle couldn't read that just now. Try again in a moment.";

    /** A problem with what the AI asked for, worded for the AI to fix and retry. */
    public static class ToolInputException extends RuntimeException {
        public ToolInputException(String message) {
            super(message);
        }
    }

    private final AiConnectProperties properties;
    private final AiUsageMeter meter;
    private final AiConnectRateLimiter rateLimiter;
    private final Clock clock;
    private final Semaphore running;
    private final JsonMapper json = JsonMapper.builder().build();

    public AiToolGuard(AiConnectProperties properties, AiUsageMeter meter, AiConnectRateLimiter rateLimiter,
                       Clock clock) {
        this.properties = properties;
        this.meter = meter;
        this.clock = clock;
        this.rateLimiter = rateLimiter;
        this.running = new Semaphore(Math.max(1, properties.getConcurrentCalls()), true);
    }

    public CallToolResult run(McpTransportContext context, String tool, Function<AiCaller, Object> body) {
        return run(context, tool, body, true);
    }

    /**
     * As above. {@code readsDatabase = false} skips the at-once slot, which exists only to protect
     * the database: get_help answers from memory, so it must not queue behind (or crowd out) the
     * tools that read training. Every other check -- the switch, the plan, both limits, the count --
     * still applies.
     */
    public CallToolResult run(McpTransportContext context, String tool, Function<AiCaller, Object> body,
                              boolean readsDatabase) {
        Object attribute = context == null ? null : context.get(AiCaller.ATTRIBUTE);
        if (!(attribute instanceof AiCaller caller)) {
            return error("Sign in to Huddle again from your AI app's connector settings.");
        }
        if (!properties.isEnabled()) {
            return error(PAUSED);
        }
        if (!caller.access().accountPlan().has(PlanFeature.AI_CONNECTIONS)) {
            return error(NO_PLAN);
        }
        if (!rateLimiter.tryConsumeToolCall(caller.accountId(), properties.getCallsPerMinute())) {
            return refused(caller, tool, MINUTE_LIMIT);
        }
        if (meter.householdCallsToday(caller.accountId()) >= properties.getCallsPerDay()) {
            return refused(caller, tool, DAY_LIMIT);
        }
        if (readsDatabase && !acquire()) {
            return refused(caller, tool, BUSY);
        }
        long started = clock.millis();
        String outcome = "ok";
        try {
            Object result = body.apply(caller);
            meter.record(caller.connectionId(), caller.accountId(), false);
            return success(result);
        } catch (ToolInputException | NotFoundException | ForbiddenException e) {
            outcome = "input";
            meter.record(caller.connectionId(), caller.accountId(), false);
            return error(e.getMessage());
        } catch (DataAccessException e) {
            outcome = "db";
            log.warn("AI tool {} failed reading the database: {}", tool, e.toString());
            return error(UNAVAILABLE);
        } catch (RuntimeException e) {
            outcome = "error";
            log.error("AI tool {} failed", tool, e);
            return error(UNAVAILABLE);
        } finally {
            if (readsDatabase) running.release();
            // Which tool, for which connection, how it went. Never the question or the data.
            log.info("ai-tool tool={} connection={} account={} outcome={} ms={}", tool, caller.connectionId(),
                    caller.accountId(), outcome, clock.millis() - started);
        }
    }

    private boolean acquire() {
        try {
            return running.tryAcquire(properties.getConcurrencyWait().toMillis(), TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private CallToolResult refused(AiCaller caller, String tool, String message) {
        meter.record(caller.connectionId(), caller.accountId(), true);
        log.info("ai-tool tool={} connection={} account={} outcome=refused reason=\"{}\"", tool,
                caller.connectionId(), caller.accountId(), message);
        return error(message);
    }

    @SuppressWarnings("unchecked")
    private CallToolResult success(Object result) {
        Map<String, Object> structured = json.convertValue(result, Map.class);
        // structuredContent for clients that read it, the same JSON as text for those that don't
        // (MCP 2025-06-18 and later recommend both).
        return CallToolResult.builder()
                .structuredContent(structured)
                .addTextContent(json.writeValueAsString(structured))
                .isError(false)
                .build();
    }

    static CallToolResult error(String message) {
        return CallToolResult.builder().addTextContent(message).isError(true).build();
    }
}
