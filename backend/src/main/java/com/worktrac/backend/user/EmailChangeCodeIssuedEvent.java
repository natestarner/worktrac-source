package com.worktrac.backend.user;

/**
 * A code to confirm a new sign-in email, for the NEW address. The raw code exists only here and on
 * the outbox row that mails it; the email_changes row holds its BCrypt hash.
 */
public record EmailChangeCodeIssuedEvent(String email, String rawCode) {
}
