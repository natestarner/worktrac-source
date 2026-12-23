package com.worktrac.backend.push;

import java.time.Duration;

/**
 * Sends one push to one device. {@link ApnsPushSender} in every environment; tests hand in their own.
 */
public interface PushSender {

    enum Result {
        /** Accepted by the push service. */
        SENT,
        /** The token will never work again (the app was removed, or the token was replaced): forget it. */
        DEAD_TOKEN
    }

    /** Whether this environment can send at all. Without it every invitation goes by email. */
    boolean isConfigured();

    /**
     * @throws PushException for anything that may work on a retry (the service unreachable, a 5xx,
     *                       a 429), so the outbox tries again
     */
    Result send(String token, PushMessage message);

    /** @param expiresAfter how long Apple keeps trying a phone that is off or has no signal */
    record PushMessage(String title, String body, String url, String collapseId, Duration expiresAfter) {
    }

    class PushException extends RuntimeException {
        public PushException(String message) {
            super(message);
        }

        public PushException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
