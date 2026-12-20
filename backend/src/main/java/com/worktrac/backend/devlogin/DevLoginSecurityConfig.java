package com.worktrac.backend.devlogin;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfigurationSource;

/**
 * Lets {@code /api/dev/login/**} be called with no session -- it exists to create one.
 *
 * <p>Its own filter chain, behind the same {@code @Profile("local")} as the controller, rather than
 * another entry in SecurityConfig's permitAll list. That list is shared by every profile; this way
 * nothing lower or production runs changes at all, and the whole dev sign-in surface lives in this
 * one package.
 */
@Configuration
@Profile("local")
public class DevLoginSecurityConfig {

    @Bean
    @Order(2)
    public SecurityFilterChain devLoginFilterChain(HttpSecurity http,
                                                   CorsConfigurationSource corsConfigurationSource)
            throws Exception {
        http
                .securityMatcher("/api/dev/login", "/api/dev/login/**")
                .cors(cors -> cors.configurationSource(corsConfigurationSource))
                // lgtm[java/spring-disabled-csrf-protection] -- local profile only; stateless, no cookie.
                .csrf(csrf -> csrf.disable())
                .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth.anyRequest().permitAll());
        return http.build();
    }
}
