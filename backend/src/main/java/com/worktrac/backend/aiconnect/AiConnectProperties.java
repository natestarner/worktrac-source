package com.worktrac.backend.aiconnect;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Settings for the AI connector (Claude, ChatGPT and Grok reading a household's training over MCP).
 *
 * <p>Every number is an environment variable so it changes without a release, like the other rate
 * limits. The full design is docs/architecture/ai-connector.md.
 *
 * <p>⚠️ {@link #enabled} is the ONE on/off switch for the whole feature: sign-up, the tools and the
 * Settings section all read it (the web app through {@code /me}'s {@code client.aiConnections}). An
 * environment variable rather than a database flag on purpose: changing it rolls out as a new
 * revision to every replica together, so no replica can disagree with another about it.
 */
@Component
@ConfigurationProperties(prefix = "app.ai-connect")
public class AiConnectProperties {

    /** The switch. Off by default, so a deploy without a signing key changes nothing. */
    private boolean enabled = false;

    /**
     * This API's public origin, e.g. {@code https://api.huddle.fitness}. ⚠️ Every URL the connector
     * publishes (the token issuer, the /mcp audience, the metadata documents, the 401 challenge) is
     * built from this, never from the request's Host: behind Azure's ingress that is not the name
     * the AI app used.
     */
    private String publicBaseUrl = "http://localhost:8080";

    /** The web app's origin, where the consent page lives ({@code /connect}). */
    private String appBaseUrl = "http://localhost:3000";

    /**
     * The ES256 signing key as a private JWK (JSON with crv P-256, x, y, d and a kid). From Key
     * Vault through the container's secret, so it is IDENTICAL on every replica. ⚠️ Never generated
     * at startup outside local dev and tests -- a key per replica would make every token fail on
     * whichever replica did not mint it.
     */
    private String signingKey = "";

    /** Local dev and tests only: make up a key when none is configured. */
    private boolean devGenerateKey = false;

    /**
     * The only https callbacks an AI app may register (exact match). Claude's hosted apps, ChatGPT,
     * and Grok's web app (published in X's developer docs as the callback to register for "Grok
     * (web)", trailing slash included; docs.x.com/tools/mcp, read 2026-12-03). Loopback callbacks (Claude Code, on the person's own computer) are allowed on top of
     * these, on any port (RFC 8252). Anything else is refused at registration.
     */
    private List<String> allowedRedirectUris = new ArrayList<>(List.of(
            "https://claude.ai/api/mcp/auth_callback",
            "https://claude.com/api/mcp/auth_callback",
            "https://chatgpt.com/connector_platform_oauth_redirect",
            "https://platform.openai.com/apps-manage/oauth",
            "https://grok.com/connectors-oauth-exchange-code/"));

    /**
     * Browser origins /mcp accepts when a request carries an Origin header (MCP transport spec, DNS
     * rebinding). A request with no Origin -- every server-to-server call from the AI apps --
     * is not affected.
     */
    private List<String> allowedOrigins = new ArrayList<>(List.of(
            "https://claude.ai", "https://claude.com", "https://chatgpt.com", "https://grok.com"));

    private Duration accessTokenTtl = Duration.ofHours(1);

    /** Idle lifetime: every refresh issues a new token with a fresh 90 days. */
    private Duration refreshTokenTtl = Duration.ofDays(90);

    /**
     * How long a just-rotated refresh token may be presented again without ending the connection.
     * Two parallel requests can both see a 401 and both refresh with the same token; without this
     * the loser of that race would look like a thief and disconnect the person.
     */
    private Duration refreshReuseLeeway = Duration.ofSeconds(30);

    /**
     * How long after a refresh token was used it may come back -- once the leeway above has passed --
     * without ending the connection, PROVIDED the token it was swapped for has never been used.
     * That is a client that lost its new token, not a thief: Claude did exactly this on lower on
     * 2026-12-02, re-sending the previous token 5.5 minutes after a successful refresh, and the
     * connection was ended. If the replacement HAS been used, two parties hold the chain and the
     * connection still ends (RFC 9700 4.14.2). Bounded at about one access token's life so a stolen
     * used token is not good for long.
     */
    private Duration lostRefreshGrace = Duration.ofHours(1);

    /** Tool calls one household may make per minute, per replica (protects CPU). */
    private int callsPerMinute = 60;

    /** Tool calls one household may make per UTC day, across all replicas. */
    private int callsPerDay = 300;

    /**
     * Tool calls one replica runs at once, for every household together. ⚠️ Sized against the
     * DATABASE, not the replica's pool: replicas x this must stay well under Azure SQL Basic's ~30
     * concurrent requests. 3 at the planned 4 replicas is 12.
     */
    private int concurrentCalls = 3;

    /** How long a call waits for one of those slots before answering "busy". */
    private Duration concurrencyWait = Duration.ofSeconds(2);

    /** Client registrations allowed per IP per hour. */
    private int registrationsPerIpPerHour = 30;

    /**
     * Sign-in requests (GET /oauth/authorize) allowed per IP, and per registered app, per hour. Each
     * one writes an ai_connect_requests row with nobody signed in, so both are bounded: per IP for
     * one caller, per app for many callers sharing one client_id. A person connecting makes one or
     * two; AiConnectCleanup deletes the rows after a day.
     */
    private int authorizationsPerIpPerHour = 30;
    private int authorizationsPerClientPerHour = 30;

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }

    public String getPublicBaseUrl() {
        return publicBaseUrl;
    }

    public void setPublicBaseUrl(String publicBaseUrl) {
        this.publicBaseUrl = stripTrailingSlash(publicBaseUrl);
    }

    public String getAppBaseUrl() {
        return appBaseUrl;
    }

    public void setAppBaseUrl(String appBaseUrl) {
        this.appBaseUrl = stripTrailingSlash(appBaseUrl);
    }

    public String getSigningKey() {
        return signingKey;
    }

    public void setSigningKey(String signingKey) {
        this.signingKey = signingKey;
    }

    public boolean isDevGenerateKey() {
        return devGenerateKey;
    }

    public void setDevGenerateKey(boolean devGenerateKey) {
        this.devGenerateKey = devGenerateKey;
    }

    public List<String> getAllowedRedirectUris() {
        return allowedRedirectUris;
    }

    public void setAllowedRedirectUris(List<String> allowedRedirectUris) {
        this.allowedRedirectUris = allowedRedirectUris;
    }

    public List<String> getAllowedOrigins() {
        return allowedOrigins;
    }

    public void setAllowedOrigins(List<String> allowedOrigins) {
        this.allowedOrigins = allowedOrigins;
    }

    public Duration getAccessTokenTtl() {
        return accessTokenTtl;
    }

    public void setAccessTokenTtl(Duration accessTokenTtl) {
        this.accessTokenTtl = accessTokenTtl;
    }

    public Duration getRefreshTokenTtl() {
        return refreshTokenTtl;
    }

    public void setRefreshTokenTtl(Duration refreshTokenTtl) {
        this.refreshTokenTtl = refreshTokenTtl;
    }

    public Duration getRefreshReuseLeeway() {
        return refreshReuseLeeway;
    }

    public void setRefreshReuseLeeway(Duration refreshReuseLeeway) {
        this.refreshReuseLeeway = refreshReuseLeeway;
    }

    public Duration getLostRefreshGrace() {
        return lostRefreshGrace;
    }

    public void setLostRefreshGrace(Duration lostRefreshGrace) {
        this.lostRefreshGrace = lostRefreshGrace;
    }

    public int getCallsPerMinute() {
        return callsPerMinute;
    }

    public void setCallsPerMinute(int callsPerMinute) {
        this.callsPerMinute = callsPerMinute;
    }

    public int getCallsPerDay() {
        return callsPerDay;
    }

    public void setCallsPerDay(int callsPerDay) {
        this.callsPerDay = callsPerDay;
    }

    public int getConcurrentCalls() {
        return concurrentCalls;
    }

    public void setConcurrentCalls(int concurrentCalls) {
        this.concurrentCalls = concurrentCalls;
    }

    public Duration getConcurrencyWait() {
        return concurrencyWait;
    }

    public void setConcurrencyWait(Duration concurrencyWait) {
        this.concurrencyWait = concurrencyWait;
    }

    public int getRegistrationsPerIpPerHour() {
        return registrationsPerIpPerHour;
    }

    public void setRegistrationsPerIpPerHour(int registrationsPerIpPerHour) {
        this.registrationsPerIpPerHour = registrationsPerIpPerHour;
    }

    public int getAuthorizationsPerIpPerHour() {
        return authorizationsPerIpPerHour;
    }

    public void setAuthorizationsPerIpPerHour(int authorizationsPerIpPerHour) {
        this.authorizationsPerIpPerHour = authorizationsPerIpPerHour;
    }

    public int getAuthorizationsPerClientPerHour() {
        return authorizationsPerClientPerHour;
    }

    public void setAuthorizationsPerClientPerHour(int authorizationsPerClientPerHour) {
        this.authorizationsPerClientPerHour = authorizationsPerClientPerHour;
    }

    /** The URL AI apps connect to, and the audience every access token is minted for. */
    public String mcpUrl() {
        return publicBaseUrl + "/mcp";
    }

    private static String stripTrailingSlash(String url) {
        if (url == null) return "";
        return url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
    }
}
