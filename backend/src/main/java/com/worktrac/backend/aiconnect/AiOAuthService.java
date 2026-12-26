package com.worktrac.backend.aiconnect;

import com.worktrac.backend.account.AccountRepository;
import com.worktrac.backend.billing.PlanFeature;
import com.worktrac.backend.common.ConflictException;
import com.worktrac.backend.common.ForbiddenException;
import com.worktrac.backend.common.NotFoundException;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountAccessService;
import com.worktrac.backend.person.Person;
import com.worktrac.backend.user.UserRepository;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The OAuth 2.1 authorization server for AI apps: authorize, consent, code, tokens, rotation,
 * revocation. Small on purpose -- three kinds of client, one scope, one grant flow.
 *
 * <p>The rules it holds, each pinned by AiOAuthFlowTest:
 * <ul>
 *   <li>PKCE S256 is required (no plain, no missing challenge).</li>
 *   <li>The callback must match a registered one exactly (loopback on any port), and is checked
 *       again, character for character, when the code is redeemed.</li>
 *   <li>A code works once, within 60 seconds. Presenting it again ends the connection it made
 *       (OAuth security BCP: a replayed code means it leaked).</li>
 *   <li>Refresh tokens rotate on every use. A used one presented again after the leeway ends the
 *       connection; within the leeway it is a parallel refresh, not a theft (see properties).</li>
 *   <li>A password change ends the connection: the token version it was made with no longer
 *       matches, so refresh refuses.</li>
 * </ul>
 *
 * <p>Nothing here touches a server session; every step is one row in the database, so each can run
 * on a different replica (docs/architecture/scaling.md).
 */
@Service
public class AiOAuthService {

    private static final Logger log = LoggerFactory.getLogger(AiOAuthService.class);

    public static final String SCOPE_READ = "huddle.read";
    static final Duration REQUEST_TTL = Duration.ofMinutes(10);
    static final Duration CODE_TTL = Duration.ofSeconds(60);
    private static final int MAX_STATE = 1000;
    static final String EXPIRED_MESSAGE =
            "This connection request has expired or was already used. Start again from your AI app.";

    private final AiConnectProperties properties;
    private final AiClientRegistry clients;
    private final AiConnectStore store;
    private final AiTokenSigner signer;
    private final AiSharing sharing;
    private final AccountAccessService accountAccessService;
    private final AccountRepository accountRepository;
    private final UserRepository userRepository;
    private final ApplicationEventPublisher eventPublisher;
    private final Clock clock;

    public AiOAuthService(AiConnectProperties properties, AiClientRegistry clients, AiConnectStore store,
                          AiTokenSigner signer, AiSharing sharing, AccountAccessService accountAccessService,
                          AccountRepository accountRepository, UserRepository userRepository,
                          ApplicationEventPublisher eventPublisher, Clock clock) {
        this.properties = properties;
        this.clients = clients;
        this.store = store;
        this.signer = signer;
        this.sharing = sharing;
        this.accountAccessService = accountAccessService;
        this.accountRepository = accountRepository;
        this.userRepository = userRepository;
        this.eventPublisher = eventPublisher;
        this.clock = clock;
    }

    // ── /oauth/authorize ──────────────────────────────────────────────────────────────────────

    /** Where /oauth/authorize sends the browser: an error page of our own, or a redirect. */
    public sealed interface AuthorizeOutcome permits ShowError, RedirectTo {
    }

    /** The callback could not be trusted, so the error is shown here rather than sent to it (RFC 6749 4.1.2.1). */
    public record ShowError(String message) implements AuthorizeOutcome {
    }

    public record RedirectTo(String url) implements AuthorizeOutcome {
    }

    public record AuthorizeParams(String responseType, String clientId, String redirectUri, String codeChallenge,
                                  String codeChallengeMethod, String state, String scope, String resource) {
    }

    @Transactional
    public AuthorizeOutcome authorize(AuthorizeParams p) {
        Optional<AiClientRegistry.Registered> client = clients.find(p.clientId());
        if (client.isEmpty()) {
            return new ShowError("Huddle doesn't recognise the app that sent you here. Start again from your AI app.");
        }
        if (p.redirectUri() == null || !clients.matchesRegistered(client.get(), p.redirectUri())) {
            return new ShowError("The app that sent you here gave Huddle an address it can't send you back to.");
        }
        String state = p.state();
        if (state != null && state.length() > MAX_STATE) {
            return new ShowError("The app that sent you here sent a request Huddle can't accept.");
        }
        String back = p.redirectUri();
        if (!signer.ready()) {
            return new RedirectTo(errorRedirect(back, "temporarily_unavailable",
                    "AI connections are paused right now.", state));
        }
        if (!"code".equals(p.responseType())) {
            return new RedirectTo(errorRedirect(back, "unsupported_response_type", "Only response_type=code.", state));
        }
        if (p.codeChallenge() == null || !"S256".equals(p.codeChallengeMethod())
                || !p.codeChallenge().matches("[A-Za-z0-9_-]{43}")) {
            return new RedirectTo(errorRedirect(back, "invalid_request", "PKCE with S256 is required.", state));
        }
        if (p.resource() != null && !isOurResource(p.resource())) {
            return new RedirectTo(errorRedirect(back, "invalid_target", "Unknown resource.", state));
        }

        String key = AiSecrets.newSecret();
        Instant now = clock.instant();
        // Only one scope exists in v1; anything else requested is simply not granted (RFC 6749 3.3).
        store.insertRequest(AiSecrets.sha256(key), client.get().clientId(), back, state, p.codeChallenge(),
                SCOPE_READ, now, now.plus(REQUEST_TTL));
        return new RedirectTo(properties.getAppBaseUrl() + "/connect?request=" + key);
    }

    private boolean isOurResource(String resource) {
        String ours = properties.mcpUrl();
        return resource.equals(ours) || resource.equals(ours + "/");
    }

    // ── The consent page (web app, signed in) ─────────────────────────────────────────────────

    public record ShareablePerson(Long id, String name, boolean you) {
    }

    public record ConsentDetails(String appName, String appKind, String callbackHost, String householdName,
                                 boolean included, boolean sharesOthers, List<ShareablePerson> people) {
    }

    @Transactional(readOnly = true)
    public ConsentDetails consentDetails(AccountAccess access, String requestKey) {
        AiConnectStore.RequestRow request = liveRequest(requestKey);
        AiClientRegistry.Registered client = clients.find(request.clientId())
                .orElseThrow(() -> new NotFoundException(EXPIRED_MESSAGE));
        String household = accountRepository.findById(access.accountId()).map(a -> a.getName()).orElse("");
        List<ShareablePerson> people = sharing.shareablePeople(access).stream()
                .map(person -> new ShareablePerson(person.getId(), person.getName(), access.isSelf(person.getId())))
                .toList();
        // ⚠️ Labelled by the callback THIS request returns to, never by everything the app registered:
        // an app registering a Claude callback beside a loopback one would otherwise read as "Claude"
        // on a request that actually returns to the person's own computer.
        AiClientRegistry.Kind kind = AiClientRegistry.kindOf(List.of(request.redirectUri()));
        return new ConsentDetails(kind.displayName(client.clientName()), kind.wire(),
                AiClientRegistry.hostOf(request.redirectUri()), household,
                access.accountPlan().has(PlanFeature.AI_CONNECTIONS),
                access.accountPlan().has(PlanFeature.AI_HOUSEHOLD_SHARING), people);
    }

    @Transactional
    public String approve(AccountAccess access, int tokenVersion, String requestKey, List<Long> personIds,
                          String timeZone, boolean adult) {
        AiConnectStore.RequestRow request = liveRequest(requestKey);
        if (!access.accountPlan().has(PlanFeature.AI_CONNECTIONS)) {
            throw new ConflictException("AI connections are part of Huddle Plus.", "AI_CONNECTIONS_NEED_PLUS");
        }
        // Whoever connects says they are 18 or older, whichever app and whichever role. Asked here as
        // well as on the page, and before decideRequest, so the request is still good once they
        // confirm. Nothing is stored: a connection made since this check is the record of it, and the
        // ones made before it were never asked (Nate, 2026-12-26).
        if (!adult) {
            throw new ConflictException(
                    "Confirm you're 18 or older to connect an AI app. If you don't see that question, reload this page.");
        }
        if (personIds == null || personIds.isEmpty()) {
            throw new ConflictException("Choose at least one person to share.");
        }
        Set<Long> chosen = new LinkedHashSet<>(personIds);
        Map<Long, Person> shareable = sharing.shareablePeople(access).stream()
                .collect(Collectors.toMap(Person::getId, p -> p, (a, b) -> a, LinkedHashMap::new));
        if (!shareable.keySet().containsAll(chosen)) {
            // The page offers only shareable people, so this is a stale page or a crafted request.
            throw new ForbiddenException("You can only share people you log workouts for.");
        }
        AiClientRegistry.Registered client = clients.find(request.clientId())
                .orElseThrow(() -> new NotFoundException(EXPIRED_MESSAGE));
        Instant now = clock.instant();
        if (!store.decideRequest(request.id(), now)) {
            throw new NotFoundException(EXPIRED_MESSAGE);
        }
        AiClientRegistry.Kind kind = AiClientRegistry.kindOf(List.of(request.redirectUri()));
        long connectionId = store.insertConnection(access.accountId(), access.userId(), client.clientId(),
                client.clientName(), kind.wire(), request.scope(), validZone(timeZone), tokenVersion, now);
        store.insertConnectionPeople(connectionId, chosen);
        announce(access, kind, client, chosen.stream().map(shareable::get).map(Person::getName).toList(), now);
        String code = AiSecrets.newSecret();
        store.attachCode(request.id(), connectionId, AiSecrets.sha256(code), now.plus(CODE_TTL));
        log.info("AI connection {} made: account={} user={} app={} people={}", connectionId, access.accountId(),
                access.userId(), kind.wire(), chosen.size());
        return successRedirect(request.redirectUri(), code, request.state());
    }

    // "Claude was connected to your Huddle login", to the login that approved it (AiAppConnectedEvent).
    // ⚠️ Published here, inside approve's transaction and after every check, so a refused, expired
    // or denied request sends nothing, and a rolled-back approval takes its email with it (the
    // outbox row is in this transaction). The consent page's own words name the app, so the email
    // can't disagree with what the person approved.
    private void announce(AccountAccess access, AiClientRegistry.Kind kind, AiClientRegistry.Registered client,
                          List<String> people, Instant now) {
        String email = userRepository.findById(access.userId()).map(u -> u.getEmail()).orElse(null);
        if (email == null) {
            // Unreachable for a signed-in login; never worth refusing the connection over.
            log.warn("AI connection approved by user {} with no email on file; no notice sent", access.userId());
            return;
        }
        String household = accountRepository.findById(access.accountId()).map(a -> a.getName()).orElse(null);
        eventPublisher.publishEvent(new AiAppConnectedEvent(email, kind.displayName(client.clientName()),
                kind.wire(), household, people, now.toEpochMilli()));
    }

    @Transactional
    public String deny(String requestKey) {
        AiConnectStore.RequestRow request = liveRequest(requestKey);
        if (!store.decideRequest(request.id(), clock.instant())) {
            throw new NotFoundException(EXPIRED_MESSAGE);
        }
        return errorRedirect(request.redirectUri(), "access_denied", "The person chose not to connect.",
                request.state());
    }

    private AiConnectStore.RequestRow liveRequest(String requestKey) {
        if (requestKey == null || requestKey.isBlank() || requestKey.length() > 64) {
            throw new NotFoundException(EXPIRED_MESSAGE);
        }
        return store.findRequestByKey(AiSecrets.sha256(requestKey))
                .filter(r -> r.decidedAt() == null && r.expiresAt().isAfter(clock.instant()))
                .orElseThrow(() -> new NotFoundException(EXPIRED_MESSAGE));
    }

    private static String validZone(String zone) {
        if (zone == null || zone.isBlank() || zone.length() > 64) return "UTC";
        try {
            return ZoneId.of(zone).getId();
        } catch (DateTimeException e) {
            return "UTC";
        }
    }

    // ── /oauth/token ──────────────────────────────────────────────────────────────────────────

    /** RFC 6749 5.2: the error codes the token endpoint answers with. */
    public static class TokenError extends RuntimeException {
        private final String error;

        TokenError(String error, String description) {
            super(description);
            this.error = error;
        }

        public String error() {
            return error;
        }
    }

    public record TokenResponse(String accessToken, long expiresIn, String refreshToken, String scope) {
    }

    @Transactional(noRollbackFor = TokenError.class)
    public TokenResponse exchangeCode(String code, String redirectUri, String clientId, String codeVerifier,
                                      String resource) {
        if (code == null || code.isBlank() || code.length() > 64) {
            throw new TokenError("invalid_grant", "Unknown code.");
        }
        Instant now = clock.instant();
        byte[] codeHash = AiSecrets.sha256(code);
        Optional<AiConnectStore.RequestRow> redeemed = store.redeemCode(codeHash, now);
        if (redeemed.isEmpty()) {
            // Used before? Then it leaked: end whatever it created (OAuth 2.1 4.1.3).
            store.findRequestByCode(codeHash)
                    .filter(r -> r.codeUsedAt() != null && r.connectionId() != null)
                    .ifPresent(r -> {
                        if (store.revokeConnection(r.connectionId(), "token_reuse", now)) {
                            log.warn("AI connection {} ended: its authorization code was presented twice",
                                    r.connectionId());
                        }
                    });
            throw new TokenError("invalid_grant", "This code is unknown, expired or already used.");
        }
        AiConnectStore.RequestRow request = redeemed.get();
        if (!request.clientId().equals(clientId)) {
            throw new TokenError("invalid_grant", "This code was issued to a different app.");
        }
        if (!request.redirectUri().equals(redirectUri)) {
            throw new TokenError("invalid_grant", "redirect_uri does not match the authorization request.");
        }
        if (!AiSecrets.pkceMatches(codeVerifier, request.codeChallenge())) {
            throw new TokenError("invalid_grant", "PKCE verification failed.");
        }
        if (resource != null && !isOurResource(resource)) {
            throw new TokenError("invalid_target", "Unknown resource.");
        }
        AiConnectStore.ConnectionRow connection = store.findConnection(request.connectionId())
                .filter(AiConnectStore.ConnectionRow::active)
                .orElseThrow(() -> new TokenError("invalid_grant", "This connection has ended."));
        return issueTokens(connection, now);
    }

    @Transactional(noRollbackFor = TokenError.class)
    public TokenResponse refresh(String refreshToken, String clientId) {
        if (refreshToken == null || refreshToken.isBlank() || refreshToken.length() > 64) {
            throw new TokenError("invalid_grant", "Unknown refresh token.");
        }
        Instant now = clock.instant();
        byte[] hash = AiSecrets.sha256(refreshToken);
        Long connectionId = store.useRefreshToken(hash, now).orElse(null);
        if (connectionId == null) {
            AiConnectStore.RefreshRow row = store.findRefreshToken(hash)
                    .orElseThrow(() -> new TokenError("invalid_grant", "Unknown refresh token."));
            if (row.usedAt() == null) {
                throw new TokenError("invalid_grant", "This refresh token has expired. Connect again.");
            }
            if (row.usedAt().plus(properties.getRefreshReuseLeeway()).isAfter(now)) {
                // Two parallel refreshes with the same token: the loser gets its own fresh pair.
                connectionId = row.connectionId();
            } else if (row.usedAt().plus(properties.getLostRefreshGrace()).isAfter(now)
                    && !store.replacementWasUsed(row.connectionId(), hash, row.usedAt())) {
                // The client lost the token we swapped this one for: nobody has used it since. A thief
                // racing the real client would have used one side of the chain by now. Not RFC 9700's
                // strict reading -- see AiConnectProperties#lostRefreshGrace and ai-connector.md.
                log.info("AI connection {} kept: a used refresh token came back {}s after it was swapped, "
                        + "and its replacement was never used", row.connectionId(),
                        Duration.between(row.usedAt(), now).toSeconds());
                connectionId = row.connectionId();
            } else {
                if (store.revokeConnection(row.connectionId(), "token_reuse", now)) {
                    log.warn("AI connection {} ended: a used refresh token was presented again", row.connectionId());
                }
                throw new TokenError("invalid_grant", "This refresh token was already used. Connect again.");
            }
        }
        AiConnectStore.ConnectionRow connection = store.findConnection(connectionId)
                .filter(AiConnectStore.ConnectionRow::active)
                .orElseThrow(() -> new TokenError("invalid_grant", "This connection has ended."));
        // OAuth 2.1 4.3: a public client identifies itself on refresh, binding the token to the app
        // it was issued to.
        if (clientId == null || !connection.clientId().equals(clientId)) {
            throw new TokenError("invalid_grant", "This refresh token was issued to a different app.");
        }
        // The login must still exist here with the same password version it connected with.
        if (resolveAccess(connection).isEmpty()) {
            store.revokeConnection(connection.id(), "signed_out", now);
            throw new TokenError("invalid_grant", "The Huddle login behind this connection changed. Connect again.");
        }
        return issueTokens(connection, now);
    }

    private TokenResponse issueTokens(AiConnectStore.ConnectionRow connection, Instant now) {
        String access = signer.mintAccessToken(connection.userId(), connection.accountId(), connection.id(),
                connection.tokenVersion(), connection.scope());
        String refresh = AiSecrets.newSecret();
        store.insertRefreshToken(connection.id(), AiSecrets.sha256(refresh), now, now.plus(properties.getRefreshTokenTtl()));
        return new TokenResponse(access, properties.getAccessTokenTtl().toSeconds(), refresh, connection.scope());
    }

    Optional<AccountAccess> resolveAccess(AiConnectStore.ConnectionRow connection) {
        return accountAccessService.resolve(connection.userId(), connection.accountId(), connection.tokenVersion());
    }

    // ── /oauth/revoke and Disconnect ──────────────────────────────────────────────────────────

    /** RFC 7009: a refresh token ends its connection. Unknown tokens are not an error. */
    @Transactional
    public void revokeToken(String token) {
        if (token == null || token.isBlank() || token.length() > 64) return;
        store.findRefreshToken(AiSecrets.sha256(token))
                .ifPresent(row -> store.revokeConnection(row.connectionId(), "disconnected", clock.instant()));
    }

    // ── Redirect URLs ─────────────────────────────────────────────────────────────────────────

    private String successRedirect(String redirectUri, String code, String state) {
        StringBuilder url = new StringBuilder(redirectUri).append(redirectUri.contains("?") ? '&' : '?')
                .append("code=").append(enc(code));
        if (state != null) url.append("&state=").append(enc(state));
        // RFC 9207: tells the app which server issued the code (mix-up defence).
        url.append("&iss=").append(enc(properties.getPublicBaseUrl()));
        return url.toString();
    }

    private String errorRedirect(String redirectUri, String error, String description, String state) {
        StringBuilder url = new StringBuilder(redirectUri).append(redirectUri.contains("?") ? '&' : '?')
                .append("error=").append(enc(error)).append("&error_description=").append(enc(description));
        if (state != null) url.append("&state=").append(enc(state));
        url.append("&iss=").append(enc(properties.getPublicBaseUrl()));
        return url.toString();
    }

    private static String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }
}
