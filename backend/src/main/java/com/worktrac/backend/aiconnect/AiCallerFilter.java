package com.worktrac.backend.aiconnect;

import com.worktrac.backend.membership.AccountAccess;
import com.worktrac.backend.membership.AccountAccessService;
import com.worktrac.backend.security.RequestDiagnosticsFilter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Optional;
import org.slf4j.MDC;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Turns a valid AI access token into an {@link AiCaller}, or refuses it.
 *
 * <p>A signature and an expiry are not enough. ⚠️ On EVERY call this re-reads:
 * <ul>
 *   <li>the connection row -- Disconnect, a replayed code or refresh token end it, on every
 *       replica, on the next call (no cache in front of it: one primary-key read);</li>
 *   <li>the login's AccountAccess, through AccountAccessService -- so a removed login, a password
 *       change (the token version no longer matches) or a role change apply at once, through the
 *       same cache and cross-replica invalidation log the app itself relies on.</li>
 * </ul>
 * Any of those failing is a 401 {@code invalid_token}: the AI app then tries its refresh token,
 * which refuses for the same reason, and the person is asked to connect again.
 *
 * <p>A lapsed PLAN is deliberately not a 401 -- see {@link AiToolGuard}: the connection pauses.
 */
class AiCallerFilter extends OncePerRequestFilter {

    private final AiConnectStore store;
    private final AccountAccessService accountAccessService;
    private final AiConnectEntryPoint entryPoint;

    AiCallerFilter(AiConnectStore store, AccountAccessService accountAccessService, AiConnectEntryPoint entryPoint) {
        this.store = store;
        this.accountAccessService = accountAccessService;
        this.entryPoint = entryPoint;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (!(authentication instanceof JwtAuthenticationToken token)) {
            // No token at all: the chain's own rule answers 401 with the discovery challenge.
            chain.doFilter(request, response);
            return;
        }
        Optional<AiCaller> caller = resolve(token.getToken());
        if (caller.isEmpty()) {
            SecurityContextHolder.clearContext();
            entryPoint.reject(response, true);
            return;
        }
        request.setAttribute(AiCaller.ATTRIBUTE, caller.get());
        MDC.put(RequestDiagnosticsFilter.USER_ID_MDC_KEY, String.valueOf(caller.get().access().userId()));
        chain.doFilter(request, response);
    }

    private Optional<AiCaller> resolve(Jwt jwt) {
        Long userId = parseLong(jwt.getSubject());
        Long accountId = numberClaim(jwt, "acc");
        Long connectionId = numberClaim(jwt, "cid");
        Long tokenVersion = numberClaim(jwt, "tv");
        if (userId == null || accountId == null || connectionId == null || tokenVersion == null) {
            return Optional.empty();
        }
        Optional<AiConnectStore.ConnectionRow> connection = store.findConnection(connectionId)
                .filter(AiConnectStore.ConnectionRow::active)
                .filter(c -> c.userId() == userId && c.accountId() == accountId);
        if (connection.isEmpty()) {
            return Optional.empty();
        }
        Optional<AccountAccess> access = accountAccessService.resolve(userId, accountId,
                tokenVersion.intValue(), jwt.getIssuedAt());
        return access.map(a -> new AiCaller(connection.get(), a));
    }

    private static Long numberClaim(Jwt jwt, String name) {
        Object value = jwt.getClaims().get(name);
        if (value instanceof Number number) return number.longValue();
        return value instanceof String s ? parseLong(s) : null;
    }

    private static Long parseLong(String value) {
        try {
            return value == null ? null : Long.valueOf(value);
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
