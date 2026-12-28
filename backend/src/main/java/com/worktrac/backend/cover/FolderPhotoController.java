package com.worktrac.backend.cover;

import com.worktrac.backend.common.NotFoundException;
import java.time.Duration;
import java.util.regex.Pattern;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * Hands out {@link FolderPhotoStore}'s files, as Azure's storage does its own: to anyone with the address. The
 * local profile only, and its security with it (as DevLoginSecurityConfig, which says why).
 */
@RestController
@Profile("local")
public class FolderPhotoController {

    private static final Pattern NAME = Pattern.compile("^[0-9a-f-]{36}(-600)?\\.jpg$");

    private final PhotoStore store;

    public FolderPhotoController(PhotoStore store) {
        this.store = store;
    }

    @GetMapping("/api/dev/photos/{name}")
    public ResponseEntity<byte[]> photo(@PathVariable String name) {
        if (!NAME.matcher(name).matches() || !(store instanceof FolderPhotoStore folder) || !folder.holds(name)) {
            throw new NotFoundException("No such photo.");
        }
        return ResponseEntity.ok().contentType(MediaType.IMAGE_JPEG)
                .cacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable()).body(store.get(name));
    }

    @Configuration
    @Profile("local")
    static class Security {

        @Bean
        @Order(3)
        SecurityFilterChain folderPhotoFilterChain(HttpSecurity http) throws Exception {
            http.securityMatcher("/api/dev/photos/*")
                    // lgtm[java/spring-disabled-csrf-protection] -- local profile only; reads alone.
                    .csrf(csrf -> csrf.disable())
                    .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                    .authorizeHttpRequests(auth -> auth.anyRequest().permitAll());
            return http.build();
        }
    }
}
