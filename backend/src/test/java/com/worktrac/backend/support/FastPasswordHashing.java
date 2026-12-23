package com.worktrac.backend.support;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

/**
 * The same BCrypt encoder as SecurityConfig, at its lowest work factor. Being slow is the point of
 * BCrypt in production (~100ms a hash), but nothing here tests that, and every test household costs
 * three: its password, its emailed code, and checking that code.
 *
 * <p>Imported by AbstractIntegrationTest, so it is test-only. Production's strength is pinned by
 * SecurityConfigPasswordStrengthTest.
 */
@TestConfiguration
public class FastPasswordHashing {

    @Bean
    @Primary
    PasswordEncoder fastPasswordEncoder() {
        return new BCryptPasswordEncoder(4);
    }
}
