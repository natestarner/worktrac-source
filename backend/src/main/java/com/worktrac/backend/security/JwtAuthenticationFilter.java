package com.worktrac.backend.security;

import com.worktrac.backend.activity.LoginActivityRecorder;
import com.worktrac.backend.config.AdminProperties;
import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountAccessService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;

import java.io.IOException;
import java.util.List;
import java.util.Optional;

public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private static final String BEARER_PREFIX = "Bearer ";

    private static final String ROLE_ADMIN = "ADMIN";

    private final TokenAuthenticator tokenAuthenticator;
    private final AdminProperties adminProperties;
    private final LoginActivityRecorder loginActivityRecorder;
    private final HandlerExceptionResolver exceptionResolver;

    public JwtAuthenticationFilter(TokenAuthenticator tokenAuthenticator, AdminProperties adminProperties,
                                   LoginActivityRecorder loginActivityRecorder,
                                   HandlerExceptionResolver exceptionResolver) {
        this.tokenAuthenticator = tokenAuthenticator;
        this.adminProperties = adminProperties;
        this.loginActivityRecorder = loginActivityRecorder;
        this.exceptionResolver = exceptionResolver;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                     FilterChain filterChain) throws ServletException, IOException {
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith(BEARER_PREFIX)) {
            String token = header.substring(BEARER_PREFIX.length());
            // A signed, unexpired token is not enough on its own -- it must still map to a live
            // membership whose token version matches. That whole question is TokenAuthenticator's
            // now, so this filter and POST /api/auth/session (which cannot use a filter, because a
            // selection token deliberately cannot authenticate through one) get a single, identical
            // answer instead of two that drifted. It used to live here, inline, which is exactly why
            // they drifted -- see TokenAuthenticator's header.
            //
            // Empty still covers four cases this must treat identically, because all four mean the
            // token is no longer usable: it was never valid, the membership never existed, it has
            // been revoked, or a password reset bumped the user's token version. Without that last
            // one, a reset did not sign the user out anywhere else -- so somebody resetting
            // precisely BECAUSE they thought they were compromised stayed compromised for up to
            // thirty more days, on a screen implying otherwise.
            //
            // Leaving the SecurityContext unset falls through to the entry point's 401, which the
            // client already handles as an expired session.
            Optional<AccountPrincipal> authenticated;
            try {
                authenticated = tokenAuthenticator.authenticate(token);
            } catch (RuntimeException ex) {
                // The check could not be MADE (it reads the database, which was down or busy). That says
                // nothing about the token, so it must not become a 401. Escaping from a filter it would:
                // no @ExceptionHandler sees it, and the container re-dispatches to /error as an anonymous
                // request (SecurityConfig, exceptionHandling), which the client reads as "signed out".
                // Handed to GlobalExceptionHandler instead, for the same honest 503 as any other route.
                exceptionResolver.resolveException(request, response, null, ex);
                return;
            }
            authenticated.ifPresent(principal -> {
                // Resolved ONCE, before the principal is visible to any handler. Everything
                // downstream reads it off the principal rather than looking it up again, so there
                // is a single answer per request and one place to breakpoint when a permission
                // decision surprises you.
                var authorities = List.of(new SimpleGrantedAuthority("ROLE_" + effectiveRole(principal)));
                var authentication =
                        new UsernamePasswordAuthenticationToken(principal, null, authorities);
                SecurityContextHolder.getContext().setAuthentication(authentication);
                // Adds the user id to the log context now that a principal actually exists.
                // RequestDiagnosticsFilter (registered ahead of this one) owns the correlation id
                // and clears BOTH keys in its finally -- filters nest, so its cleanup runs after
                // this one returns. Split this way because each filter only writes what it knows:
                // the correlation id is available from a header on every request, the user id only
                // once a token has been parsed.
                MDC.put(RequestDiagnosticsFilter.USER_ID_MDC_KEY, String.valueOf(principal.userId()));
                // "This login used Huddle today, on this platform" for the admin portal. A map
                // lookup on every request but the day's first, whose write is queued off this
                // thread -- it can neither slow nor fail the request (see LoginActivityRecorder).
                // The client comes from the MDC, already sanitized by RequestDiagnosticsFilter.
                loginActivityRecorder.record(principal.userId(),
                        MDC.get(RequestDiagnosticsFilter.CLIENT_MDC_KEY));
            });
        }
        filterChain.doFilter(request, response);
    }

    // ADMIN_EMAILS is the real source of truth for who is an admin; the role claim is a snapshot
    // taken at login (admin-portal.md). Re-checking the allowlist here means removing someone from
    // it takes effect on their very NEXT REQUEST rather than at their next login -- which, with a
    // 30-day token, could have been a month away.
    //
    // Costs nothing: AdminProperties is in-memory configuration, so there is no lookup to pay for.
    // It can only ever DEMOTE -- a token claiming USER is never promoted here, because the claim is
    // what the account actually had when it was issued. Never invert that: failing open to ADMIN is
    // the one outcome this must not have.
    private String effectiveRole(AccountPrincipal principal) {
        if (ROLE_ADMIN.equals(principal.role()) && !adminProperties.isAdminEmail(principal.email())) {
            return "USER";
        }
        return principal.role();
    }
}
