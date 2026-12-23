package com.worktrac.backend.config;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertTrue;

// Integration tests hash passwords at BCrypt's lowest strength (support/FastPasswordHashing), so
// nothing else would notice if the real encoder were weakened.
class SecurityConfigPasswordStrengthTest {

    @Test
    void theRealEncoderHashesAtStrengthTen() {
        String hash = new SecurityConfig().passwordEncoder().encode("password123");

        assertTrue(hash.startsWith("$2a$10$"), "unexpected BCrypt strength: " + hash.substring(0, 7));
    }
}
