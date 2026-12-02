package com.worktrac.backend.aiconnect;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * The random values and one-way hashes the OAuth piece is built from.
 *
 * <p>Every secret the connector hands out (request keys, one-time codes, refresh tokens) is 32
 * random bytes, and only its SHA-256 is ever stored. A plain hash is right here, unlike passwords:
 * the input is 256 bits of randomness, so there is nothing to guess and nothing a slow hash would
 * protect. Lookup is by hash, so no comparison of secrets happens in Java at all.
 */
final class AiSecrets {

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Base64.Encoder URL = Base64.getUrlEncoder().withoutPadding();

    private AiSecrets() {
    }

    /** 32 random bytes, base64url without padding (43 characters). */
    static String newSecret() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return URL.encodeToString(bytes);
    }

    /** A shorter random id for public values (client ids). 16 bytes. */
    static String newPublicId() {
        byte[] bytes = new byte[16];
        RANDOM.nextBytes(bytes);
        return URL.encodeToString(bytes);
    }

    static byte[] sha256(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is always available", e);
        }
    }

    /**
     * PKCE S256 (RFC 7636): base64url(SHA-256(verifier)) must equal the challenge sent at the start.
     * Compared in constant time, though the challenge is not itself a secret.
     */
    static boolean pkceMatches(String codeVerifier, String codeChallenge) {
        if (codeVerifier == null || codeChallenge == null) return false;
        // RFC 7636 4.1: 43 to 128 characters of the unreserved set.
        if (codeVerifier.length() < 43 || codeVerifier.length() > 128
                || !codeVerifier.matches("[A-Za-z0-9._~-]+")) {
            return false;
        }
        byte[] computed = URL.encodeToString(sha256(codeVerifier)).getBytes(StandardCharsets.US_ASCII);
        return MessageDigest.isEqual(computed, codeChallenge.getBytes(StandardCharsets.US_ASCII));
    }
}
