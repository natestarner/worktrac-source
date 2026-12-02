package com.worktrac.backend.aiconnect;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.AuthenticationEntryPoint;

/**
 * The 401 an AI app gets from /mcp: the MCP authorization spec's challenge, pointing at the
 * protected-resource metadata so the app can discover where to sign in (RFC 9728 section 5.1).
 *
 * <p>{@code setStatus}, never {@code sendError}: sendError re-dispatches to /error, which runs the
 * main chain as anonymous (backend-core.md, "PermissionInterceptor throws").
 */
class AiConnectEntryPoint implements AuthenticationEntryPoint {

    private final AiConnectProperties properties;

    AiConnectEntryPoint(AiConnectProperties properties) {
        this.properties = properties;
    }

    @Override
    public void commence(HttpServletRequest request, HttpServletResponse response,
                         AuthenticationException authException) {
        boolean hadToken = request.getHeader("Authorization") != null;
        reject(response, hadToken);
    }

    void reject(HttpServletResponse response, boolean invalidToken) {
        StringBuilder challenge = new StringBuilder("Bearer resource_metadata=\"")
                .append(properties.getPublicBaseUrl()).append("/.well-known/oauth-protected-resource/mcp\"");
        if (invalidToken) {
            challenge.append(", error=\"invalid_token\"");
        }
        challenge.append(", scope=\"").append(AiOAuthService.SCOPE_READ).append('"');
        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        response.setHeader("WWW-Authenticate", challenge.toString());
    }
}
