package com.worktrac.backend.aiconnect;

import com.worktrac.backend.ratelimit.AiConnectRateLimiter;
import com.worktrac.backend.security.ClientIpResolver;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.HtmlUtils;

/**
 * The public OAuth and discovery endpoints AI apps call. Outside {@code /api} on purpose: no app
 * session exists here (the AI app's own server calls them), so they are {@code permitAll} in
 * SecurityConfig and each checks what it needs itself. Nothing here sets or reads a cookie.
 *
 * <p>Every published URL is built from {@code app.ai-connect.public-base-url}, never the request's
 * Host, which behind Azure's ingress is not the name the AI app used.
 */
@RestController
public class AiOAuthController {

    private final AiConnectProperties properties;
    private final AiOAuthService oauth;
    private final AiClientRegistry clients;
    private final AiTokenSigner signer;
    private final AiConnectRateLimiter rateLimiter;
    private final Clock clock;

    public AiOAuthController(AiConnectProperties properties, AiOAuthService oauth, AiClientRegistry clients,
                             AiTokenSigner signer, AiConnectRateLimiter rateLimiter, Clock clock) {
        this.properties = properties;
        this.oauth = oauth;
        this.clients = clients;
        this.signer = signer;
        this.rateLimiter = rateLimiter;
        this.clock = clock;
    }

    // ── Discovery ─────────────────────────────────────────────────────────────────────────────

    /** RFC 9728: where /mcp's tokens come from. Served at both the root and the /mcp-suffixed path. */
    @GetMapping({"/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"})
    public ResponseEntity<Map<String, Object>> protectedResource() {
        if (!signer.ready()) return ResponseEntity.notFound().build();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("resource", properties.mcpUrl());
        body.put("authorization_servers", List.of(properties.getPublicBaseUrl()));
        body.put("scopes_supported", List.of(AiOAuthService.SCOPE_READ));
        body.put("bearer_methods_supported", List.of("header"));
        body.put("resource_name", "Huddle");
        body.put("resource_documentation", properties.getAppBaseUrl() + "/app/help#ai");
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofHours(1))).body(body);
    }

    /** RFC 8414. */
    @GetMapping("/.well-known/oauth-authorization-server")
    public ResponseEntity<Map<String, Object>> authorizationServer() {
        if (!signer.ready()) return ResponseEntity.notFound().build();
        String base = properties.getPublicBaseUrl();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("issuer", base);
        body.put("authorization_endpoint", base + "/oauth/authorize");
        body.put("token_endpoint", base + "/oauth/token");
        body.put("registration_endpoint", base + "/oauth/register");
        body.put("revocation_endpoint", base + "/oauth/revoke");
        body.put("jwks_uri", base + "/oauth/jwks");
        body.put("scopes_supported", List.of(AiOAuthService.SCOPE_READ));
        body.put("response_types_supported", List.of("code"));
        body.put("grant_types_supported", List.of("authorization_code", "refresh_token"));
        body.put("code_challenge_methods_supported", List.of("S256"));
        body.put("token_endpoint_auth_methods_supported", List.of("none"));
        body.put("revocation_endpoint_auth_methods_supported", List.of("none"));
        body.put("authorization_response_iss_parameter_supported", true);
        body.put("service_documentation", properties.getAppBaseUrl() + "/app/help#ai");
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofHours(1))).body(body);
    }

    @GetMapping("/oauth/jwks")
    public ResponseEntity<Map<String, Object>> jwks() {
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofHours(1))).body(signer.publicJwks());
    }

    // ── Registration (RFC 7591) ───────────────────────────────────────────────────────────────

    public record RegistrationRequest(List<String> redirect_uris, String client_name) {
    }

    @PostMapping(value = "/oauth/register", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<Map<String, Object>> register(@RequestBody RegistrationRequest request,
                                                        HttpServletRequest http) {
        if (!signer.ready()) {
            return oauthError(HttpStatus.SERVICE_UNAVAILABLE, "temporarily_unavailable",
                    "AI connections are paused right now.");
        }
        if (!rateLimiter.tryConsumeRegistration(ClientIpResolver.resolveClientIp(http),
                properties.getRegistrationsPerIpPerHour())) {
            return oauthError(HttpStatus.TOO_MANY_REQUESTS, "slow_down", "Too many registrations. Try again later.");
        }
        try {
            AiClientRegistry.Registered client = clients.register(request.redirect_uris(), request.client_name());
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("client_id", client.clientId());
            body.put("client_id_issued_at", clock.instant().getEpochSecond());
            body.put("client_name", client.clientName());
            body.put("redirect_uris", client.redirectUris());
            body.put("grant_types", List.of("authorization_code", "refresh_token"));
            body.put("response_types", List.of("code"));
            // A public client whatever was asked for: PKCE, not a secret, is what binds the code.
            body.put("token_endpoint_auth_method", "none");
            body.put("scope", AiOAuthService.SCOPE_READ);
            return ResponseEntity.status(HttpStatus.CREATED).cacheControl(CacheControl.noStore()).body(body);
        } catch (AiClientRegistry.RegistrationRefused refused) {
            return oauthError(HttpStatus.BAD_REQUEST, refused.error(), refused.getMessage());
        }
    }

    // ── Authorization ─────────────────────────────────────────────────────────────────────────

    @GetMapping("/oauth/authorize")
    public ResponseEntity<String> authorize(@RequestParam(name = "response_type", required = false) String responseType,
                                            @RequestParam(name = "client_id", required = false) String clientId,
                                            @RequestParam(name = "redirect_uri", required = false) String redirectUri,
                                            @RequestParam(name = "code_challenge", required = false) String codeChallenge,
                                            @RequestParam(name = "code_challenge_method", required = false) String method,
                                            @RequestParam(name = "state", required = false) String state,
                                            @RequestParam(name = "scope", required = false) String scope,
                                            @RequestParam(name = "resource", required = false) String resource,
                                            HttpServletRequest http) {
        // First: a sign-in request that passes validation writes a row, and nobody is signed in
        // here. Our own page rather than an error sent to the callback, which is unchecked so far.
        if (!rateLimiter.tryConsumeAuthorization(ClientIpResolver.resolveClientIp(http), clientId,
                properties.getAuthorizationsPerIpPerHour(), properties.getAuthorizationsPerClientPerHour())) {
            return errorPage(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many tries to connect an AI app just now. Wait an hour, then start again from Claude or ChatGPT.");
        }
        AiOAuthService.AuthorizeOutcome outcome = oauth.authorize(new AiOAuthService.AuthorizeParams(
                responseType, clientId, redirectUri, codeChallenge, method, state, scope, resource));
        if (outcome instanceof AiOAuthService.RedirectTo redirect) {
            return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(redirect.url()))
                    .cacheControl(CacheControl.noStore()).build();
        }
        // A plain page of our own: the callback could not be trusted, so the error is not sent to it.
        return errorPage(HttpStatus.BAD_REQUEST, ((AiOAuthService.ShowError) outcome).message());
    }

    private static ResponseEntity<String> errorPage(HttpStatus status, String message) {
        String html = "<!doctype html><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\">"
                + "<title>Huddle</title><body style=\"font-family:system-ui;max-width:32rem;margin:3rem auto;"
                + "padding:0 1rem;line-height:1.5\"><h1>Couldn't connect to Huddle</h1><p>"
                + HtmlUtils.htmlEscape(message) + "</p></body>";
        return ResponseEntity.status(status).contentType(MediaType.TEXT_HTML).cacheControl(CacheControl.noStore())
                .header("X-Frame-Options", "DENY").header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
                .body(html);
    }

    // ── Tokens (RFC 6749 section 5) ───────────────────────────────────────────────────────────

    @PostMapping(value = "/oauth/token", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    public ResponseEntity<Map<String, Object>> token(@RequestParam(name = "grant_type", required = false) String grantType,
                                                     @RequestParam(name = "code", required = false) String code,
                                                     @RequestParam(name = "redirect_uri", required = false) String redirectUri,
                                                     @RequestParam(name = "client_id", required = false) String clientId,
                                                     @RequestParam(name = "code_verifier", required = false) String codeVerifier,
                                                     @RequestParam(name = "refresh_token", required = false) String refreshToken,
                                                     @RequestParam(name = "resource", required = false) String resource) {
        if (!signer.canSign()) {
            return oauthError(HttpStatus.BAD_REQUEST, "temporarily_unavailable", "AI connections are paused right now.");
        }
        try {
            AiOAuthService.TokenResponse tokens;
            if ("authorization_code".equals(grantType)) {
                tokens = oauth.exchangeCode(code, redirectUri, clientId, codeVerifier, resource);
            } else if ("refresh_token".equals(grantType)) {
                tokens = oauth.refresh(refreshToken, clientId);
            } else {
                return oauthError(HttpStatus.BAD_REQUEST, "unsupported_grant_type", "Use authorization_code or refresh_token.");
            }
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("access_token", tokens.accessToken());
            body.put("token_type", "Bearer");
            body.put("expires_in", tokens.expiresIn());
            body.put("refresh_token", tokens.refreshToken());
            body.put("scope", tokens.scope());
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header("Pragma", "no-cache").body(body);
        } catch (AiOAuthService.TokenError error) {
            return oauthError(HttpStatus.BAD_REQUEST, error.error(), error.getMessage());
        }
    }

    /** RFC 7009: always 200, whether or not the token was known. */
    @PostMapping(value = "/oauth/revoke", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    public ResponseEntity<Void> revoke(@RequestParam(name = "token", required = false) String token) {
        oauth.revokeToken(token);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).build();
    }

    private static ResponseEntity<Map<String, Object>> oauthError(HttpStatus status, String error, String description) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("error", error);
        body.put("error_description", description);
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).body(body);
    }
}
