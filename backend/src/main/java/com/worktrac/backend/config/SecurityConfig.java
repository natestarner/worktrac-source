package com.worktrac.backend.config;

import com.worktrac.backend.security.AuthRequestLoggingFilter;
import com.worktrac.backend.activity.LoginActivityRecorder;
import com.worktrac.backend.security.JwtAuthenticationFilter;
import com.worktrac.backend.security.TokenAuthenticator;
import com.worktrac.backend.security.RequestDiagnosticsFilter;
import com.worktrac.backend.security.RequestSizeLimitFilter;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.servlet.HandlerExceptionResolver;

@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http,
                                                     TokenAuthenticator tokenAuthenticator,
                                                     CorsConfigurationSource corsConfigurationSource,
                                                     RequestLimitProperties requestLimitProperties,
                                                     AdminProperties adminProperties,
                                                     LoginActivityRecorder loginActivityRecorder,
                                                     @Qualifier("handlerExceptionResolver")
                                                     HandlerExceptionResolver exceptionResolver,
                                                     // On in lower only -- see RequestDiagnosticsFilter.
                                                     @Value("${app.request-log.enabled:false}") boolean logEveryRequest)
            throws Exception {
        http
                .cors(cors -> cors.configurationSource(corsConfigurationSource))
                // CSRF protection defends session-cookie auth from forged cross-site requests
                // the browser auto-attaches cookies to. This API is stateless and auth-by-Bearer-
                // JWT only (read from localStorage by the frontend, never a cookie), so there is
                // no ambient credential for a forged request to ride on -- CSRF does not apply.
                // lgtm[java/spring-disabled-csrf-protection]
                .csrf(csrf -> csrf.disable())
                .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        // /api/auth/session is permitAll because a SELECTION token cannot authenticate
                        // through the filter by design (JwtService.parseToken refuses any token
                        // carrying scp), so an authenticated matcher here would make finishing a
                        // multi-household login impossible. The route reads the header itself and
                        // hands it to TokenAuthenticator -- the SAME validator this filter uses, so
                        // "cannot use the filter" no longer means "gets a weaker check". It did
                        // once; see TokenAuthenticator's header.
                        // /api/auth/accept-invite and /api/auth/invite/preview are permitAll for the
                        // same reason as /session: the caller has no session yet, and the emailed
                        // token is what stands in for one. Each verifies that token itself -- see
                        // MembershipInviteService.requireValidInvite.
                        //
                        // ⚠️ permitAll here does NOT mean unauthenticated. JwtAuthenticationFilter
                        // still runs, so a caller who happens to be signed in arrives with a fully
                        // validated principal -- which is exactly what lets accept-invite recognise
                        // an invitee who is already signed in as the invited address without
                        // hand-parsing (and under-validating) the header. See CurrentUser.optional.
                        .requestMatchers("/api/auth/register", "/api/auth/login", "/api/auth/session",
                                "/api/auth/accept-invite", "/api/auth/invite/preview",
                                // The "This wasn't me" link on an email change (EmailChangeService):
                                // whoever opens it has no session; the link is the credential.
                                "/api/auth/email-change/secure/preview", "/api/auth/email-change/secure",
                                "/api/auth/confirm-email",
                                "/api/auth/resend-code", "/api/auth/forgot-password", "/api/auth/reset-password",
                                "/api/auth/resend-reset-code", "/api/auth/test/pending-code",
                                "/api/auth/test/email-outcome",
                                "/api/auth/test/billing-plan",
                                // Both @Profile({"local","lower"}) AND shared-secret gated in
                                // TestSupportController; permitAll here only means the security
                                // chain does not additionally demand a JWT, which these have no way
                                // to supply -- they exist to CREATE the login a test then signs in as.
                                "/api/auth/test/member",
                                "/api/auth/test/member-visibility",
                                "/api/auth/test/early-access",
                                "/api/auth/test/creator",
                                "/api/auth/test/pending-invite",
                                "/api/auth/test/pending-secure-link",
                                // Test-only stand-in for Apple/Google tokens; same two gates as
                                // the routes above (TestIdentityTokens' @Profile + the shared key).
                                "/api/auth/test/id-token").permitAll()
                        // Sign in with Apple / Google: no session yet, the provider's ID token is
                        // the credential (SocialSignInController). ONE path segment only, so this
                        // can never widen to anything nested under it.
                        .requestMatchers(HttpMethod.POST, "/api/auth/oauth/*").permitAll()
                        .requestMatchers("/actuator/health").permitAll()
                        // The Container Apps liveness/readiness probes. Same public, detail-free
                        // answer as /actuator/health (show-details: never).
                        .requestMatchers("/actuator/health/liveness", "/actuator/health/readiness").permitAll()
                        // Server-to-server (Azure Event Grid), no JWT possible -- gated instead
                        // by EmailDeliveryWebhookController's own query-param shared secret.
                        .requestMatchers("/api/webhooks/email-delivery").permitAll()
                        // Server-to-server (Stripe), no JWT possible -- gated instead by Stripe's
                        // own request signature, verified against the raw body in
                        // StripeWebhookController. An environment with no webhook secret rejects
                        // every call rather than defaulting open.
                        .requestMatchers("/api/webhooks/stripe").permitAll()
                        // Server-to-server (App Store, later Google Play), no JWT possible -- gated by
                        // the store's own signature, verified by its StoreBillingProvider before
                        // anything is read. An unconfigured store rejects every call (401).
                        .requestMatchers(HttpMethod.POST, "/api/webhooks/store/*").permitAll()
                        // Server-to-server (Apple), no JWT of OURS possible -- authenticated by the
                        // notification itself, an Apple-signed JWT addressed to our client id,
                        // verified in AppleNotificationController before anything is read.
                        .requestMatchers(HttpMethod.POST, "/api/webhooks/apple-sign-in").permitAll()
                        // Anonymous page counts from the marketing site and the web app. Adds one to
                        // an allowlisted page's daily count and answers 204 with nothing to read; see
                        // PageViewController for the rate limits and why it sits outside /api.
                        .requestMatchers(HttpMethod.POST, "/public/page-views").permitAll()
                        // A shared routine's public page (Duet loop 2): GET only, the routine behind a
                        // live link and nothing else of anyone's, rate-limited per IP and globally. See
                        // SharedRoutineController. Add (POST .../add) stays authenticated.
                        .requestMatchers(HttpMethod.GET, "/api/shared/*", "/api/shared/*/preview",
                                "/api/shared/*/preview.jpg").permitAll()
                        // A shared program's, by the same rules (SharedProgramController).
                        .requestMatchers(HttpMethod.GET, "/api/shared-programs/*", "/api/shared-programs/*/preview",
                                "/api/shared-programs/*/preview.jpg").permitAll()
                        // The AI connector's OAuth and discovery endpoints (aiconnect/AiOAuthController).
                        // Called by Claude's and ChatGPT's own servers, which hold no Huddle session: each
                        // checks what it needs itself (PKCE, the code, the refresh token). /mcp is NOT
                        // here -- it has its own filter chain (AiConnectSecurityConfig) that accepts
                        // only AI tokens.
                        .requestMatchers(HttpMethod.GET, "/.well-known/oauth-protected-resource",
                                "/.well-known/oauth-protected-resource/mcp",
                                "/.well-known/oauth-authorization-server",
                                "/oauth/authorize", "/oauth/jwks").permitAll()
                        .requestMatchers(HttpMethod.POST, "/oauth/register", "/oauth/token", "/oauth/revoke").permitAll()
                        .requestMatchers("/api/admin/**").hasRole("ADMIN")
                        .anyRequest().authenticated())
                // setStatus, not sendError: sendError triggers the servlet container's internal
                // forward to /error, which re-runs the whole security filter chain for that
                // forwarded dispatch -- and since this app is stateless (no session-persisted
                // SecurityContext), that second pass sees an anonymous principal, not the
                // original JWT auth. For a plain 401 that's invisible (anonymous -> still 401),
                // but for accessDeniedHandler's 403 case the forwarded, now-anonymous request
                // fails .anyRequest().authenticated() and gets sent to the entry point instead,
                // silently downgrading every real 403 into a 401 (confirmed live: MockMvc never
                // catches this since it doesn't perform a real container-level error dispatch).
                .exceptionHandling(e -> e
                        .authenticationEntryPoint((request, response, authException) -> response.setStatus(401))
                        .accessDeniedHandler((request, response, deniedException) -> response.setStatus(403)))
                // Order matters here: addFilterBefore resolves each filter's position
                // imperatively as this chain executes, so JwtAuthenticationFilter must be given
                // a registered order (relative to the standard UsernamePasswordAuthenticationFilter)
                // before anything can be positioned relative to it -- registering
                // AuthRequestLoggingFilter first would throw "does not have a registered order"
                // (confirmed by a real BeanCreationException without this ordering).
                // RequestDiagnosticsFilter goes ahead of both, so a request rejected before it ever
                // reaches a controller is still tagged with its correlation id in the logs. Same
                // "must be positioned relative to an already-registered filter" constraint as
                // above, hence relative to AuthRequestLoggingFilter rather than to the chain head.
                .addFilterBefore(new JwtAuthenticationFilter(tokenAuthenticator, adminProperties, loginActivityRecorder,
                                exceptionResolver),
                        UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(new AuthRequestLoggingFilter(), JwtAuthenticationFilter.class)
                .addFilterBefore(new RequestDiagnosticsFilter(logEveryRequest), AuthRequestLoggingFilter.class)
                // Ahead of everything: an oversized body must be refused before anything reads it.
                // Nothing bounded request bodies before this -- Tomcat's maxPostSize covers only
                // form-encoded bodies, so a single multi-gigabyte POST to the unauthenticated
                // /api/auth/register was read straight into the heap and OOM'd the container.
                .addFilterBefore(new RequestSizeLimitFilter(requestLimitProperties), RequestDiagnosticsFilter.class);
        return http.build();
    }
}
