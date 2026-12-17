package com.worktrac.backend.user;

/**
 * A login's sign-in email changed. Two emails, so two outbox rows (one per recipient,
 * RegistrationEmailEventListener): the notice to the OLD address, with the "This wasn't me" link,
 * and the confirmation to the NEW one.
 *
 * <p>Published inside {@link EmailChangeService#confirm}'s transaction, after every check, so a
 * refused or rolled-back change emails nobody.
 *
 * @param changeId         the email_changes row, half of the link
 * @param rawSecureToken   the other half; its BCrypt hash is on the row. Exists only here.
 * @param occurredAtMillis epoch millis: the outbox's ObjectMapper has no java.time module.
 */
public record EmailChangedEvent(
        Long changeId,
        String oldEmail,
        String newEmail,
        String rawSecureToken,
        long occurredAtMillis) {
}
