package com.worktrac.backend.user;

import com.worktrac.backend.config.JwtProperties;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Base64;

/**
 * Ties a pending sign-up to the browser that filled in the form. {@code register} hands the key out,
 * {@code confirm-email} takes it back, and a key from any other submission of the form is refused.
 *
 * <p>There is one pending row per email, and a second submission replaces it.
 *
 * <p>Worked out, not stored: a MAC over the row's password hash, which is salted, so it differs for every
 * submission and stays the same across a resend. The prefix keeps it from ever being a value the JWT
 * code signs with the same secret.
 */
@Component
class SignUpKey {

    private static final String ALGORITHM = "HmacSHA256";
    private static final String PURPOSE = "sign-up-key:";

    private final SecretKeySpec secret;

    SignUpKey(JwtProperties jwtProperties) {
        this.secret = new SecretKeySpec(jwtProperties.getSecret().getBytes(StandardCharsets.UTF_8), ALGORITHM);
    }

    String of(PendingRegistration pending) {
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(secret);
            byte[] value = mac.doFinal((PURPOSE + pending.getEmail() + ":" + pending.getPasswordHash())
                    .getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(value);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Could not work out a sign-up key", e);
        }
    }

    boolean matches(PendingRegistration pending, String key) {
        return MessageDigest.isEqual(of(pending).getBytes(StandardCharsets.UTF_8), key.getBytes(StandardCharsets.UTF_8));
    }
}
