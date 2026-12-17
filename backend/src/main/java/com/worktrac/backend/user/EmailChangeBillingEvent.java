package com.worktrac.backend.user;

/**
 * A login's email changed: the Stripe customer of each household it owns should follow
 * (billing.StripeCustomerEmailSync). Its own event, not {@link EmailChangedEvent}, so the billing
 * outbox row never carries the "This wasn't me" token.
 */
public record EmailChangeBillingEvent(Long userId, String oldEmail, String newEmail) {
}
