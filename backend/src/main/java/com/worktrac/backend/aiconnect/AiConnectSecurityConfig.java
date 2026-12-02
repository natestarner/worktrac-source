package com.worktrac.backend.aiconnect;

import com.worktrac.backend.config.RequestLimitProperties;
import com.worktrac.backend.membership.AccountAccessService;
import com.worktrac.backend.security.RequestDiagnosticsFilter;
import com.worktrac.backend.security.RequestSizeLimitFilter;
import io.modelcontextprotocol.common.McpTransportContext;
import io.modelcontextprotocol.server.transport.DefaultServerTransportSecurityValidator;
import java.util.HashMap;
import java.util.Map;
import org.springframework.ai.mcp.customizer.McpServerCustomizer;
import org.springframework.ai.mcp.server.webmvc.transport.WebMvcStatelessServerTransport;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.SecurityFilterChain;

/**
 * The /mcp endpoint's own security: a filter chain that accepts ONLY the AI connector's tokens.
 *
 * <p>⚠️ A separate chain, ordered ahead of SecurityConfig's, so the two token kinds never meet:
 * the app's JwtAuthenticationFilter does not run here (an app session token is a 401 on /mcp), and
 * this chain's resource-server filter does not run on /api (an AI token is a 401 there, because
 * the app's HS256 check cannot verify an ES256 token). {@code AiTokenSeparationTest} pins both.
 *
 * <p>Stateless like the rest of the API: no session, no cookie, so CSRF does not apply.
 */
@Configuration
public class AiConnectSecurityConfig {

    @Bean
    @Order(1)
    public SecurityFilterChain aiConnectFilterChain(HttpSecurity http, AiTokenSigner signer,
                                                    AiConnectProperties properties, AiConnectStore store,
                                                    AccountAccessService accountAccessService,
                                                    RequestLimitProperties requestLimitProperties,
                                                    @Value("${app.request-log.enabled:false}") boolean logEveryRequest)
            throws Exception {
        AiConnectEntryPoint entryPoint = new AiConnectEntryPoint(properties);
        http
                .securityMatcher("/mcp", "/mcp/**")
                // lgtm[java/spring-disabled-csrf-protection] -- bearer tokens only, no cookie.
                .csrf(csrf -> csrf.disable())
                .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
                .oauth2ResourceServer(rs -> rs
                        .jwt(jwt -> jwt.decoder(signer.decoder()))
                        .authenticationEntryPoint(entryPoint))
                .exceptionHandling(e -> e
                        .authenticationEntryPoint(entryPoint)
                        .accessDeniedHandler((request, response, denied) -> response.setStatus(403)))
                .addFilterAfter(new AiCallerFilter(store, accountAccessService, entryPoint),
                        BearerTokenAuthenticationFilter.class)
                // The same first two filters as the app's chain: a correlation id on every line
                // (and the MDC cleared afterwards), and no oversized body read into the heap.
                .addFilterBefore(new RequestDiagnosticsFilter(logEveryRequest), BearerTokenAuthenticationFilter.class)
                .addFilterBefore(new RequestSizeLimitFilter(requestLimitProperties), RequestDiagnosticsFilter.class);
        return http.build();
    }

    /**
     * Hands the transport two things: the caller the filter resolved (into each tool's context),
     * and the Origin check the MCP transport spec requires against DNS rebinding. A request with no
     * Origin -- every server-to-server call from Claude and ChatGPT -- passes; a browser page from
     * any origin not listed is refused.
     */
    @Bean
    public McpServerCustomizer<WebMvcStatelessServerTransport.Builder> aiConnectTransportCustomizer(
            AiConnectProperties properties) {
        return builder -> builder
                .securityValidator(DefaultServerTransportSecurityValidator.builder()
                        .allowedOrigins(properties.getAllowedOrigins())
                        .build())
                .contextExtractor(serverRequest -> {
                    Map<String, Object> values = new HashMap<>();
                    Object caller = serverRequest.servletRequest().getAttribute(AiCaller.ATTRIBUTE);
                    if (caller != null) {
                        values.put(AiCaller.ATTRIBUTE, caller);
                    }
                    return McpTransportContext.create(values);
                });
    }
}
