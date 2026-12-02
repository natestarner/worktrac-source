package com.worktrac.backend.billing;

import com.worktrac.backend.common.RecordingCap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;

// Persists one row per billing lifecycle event, independent of whatever transaction the caller is
// in. Mirrors RegistrationAuditService, including the reason REQUIRES_NEW is load-bearing rather
// than incidental: several failure branches record-then-throw, and without its own transaction the
// row recording the failure would roll back along with everything else -- making failures the one
// thing this table never captured.
//
// Every method here is annotated, not just the widest one. Spring's transactional advice is applied
// by a proxy around the bean, which only intercepts calls arriving from OUTSIDE the class, so a
// shorthand overload delegating via a plain self-call would silently run inside the caller's
// transaction. RegistrationAuditService documents the same trap, found there by a real test failure.
@Service
public class BillingAuditService {

    private static final Logger log = LoggerFactory.getLogger(BillingAuditService.class);

    private static final int MAX_DETAIL_LENGTH = 1000;

    /** Rows a forged or garbled webhook may write, per replica per hour. See {@link #recordUnverified}. */
    public static final int UNVERIFIED_PER_HOUR = 30;

    private final RecordingCap unverifiedCap =
            new RecordingCap("Unverified billing webhooks", Duration.ofHours(1), UNVERIFIED_PER_HOUR);

    private final BillingEventRepository repository;
    private final Clock clock;
    private final TransactionTemplate ownTransaction;

    public BillingAuditService(BillingEventRepository repository, Clock clock,
                               PlatformTransactionManager transactionManager) {
        this.repository = repository;
        this.clock = clock;
        this.ownTransaction = new TransactionTemplate(transactionManager);
        this.ownTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void record(Long accountId, String stripeEventId, BillingEventType eventType, String detail) {
        repository.save(new BillingEvent(accountId, stripeEventId, eventType, truncate(detail),
                clock.instant()));
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void record(Long accountId, BillingEventType eventType, String detail) {
        record(accountId, null, eventType, detail);
    }

    /**
     * A webhook that did not verify: no account, and nobody it could have come from. Capped
     * ({@link RecordingCap}), because the webhook routes are open to anyone and every rejection
     * used to write a row -- a loop of forged posts grew this table without bound (pre-1.6 security
     * review, 2026-12-02). Real deliveries verify and never come here. What the cap drops is logged.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordUnverified(BillingEventType eventType, String detail) {
        if (!unverifiedCap.tryRecord(clock.instant())) {
            return;
        }
        repository.save(new BillingEvent(null, null, eventType, truncate(detail), clock.instant()));
    }

    // Returns false when this Stripe event has already been recorded, which is how webhook
    // idempotency is enforced: V57's filtered unique index on stripe_event_id is the dedup point,
    // and the constraint violation IS the "already seen" signal. There is deliberately no
    // "have I seen this?" SELECT beforehand -- a check-then-insert has a race the index does not,
    // and two mechanisms for one job is the bug this codebase keeps paying for elsewhere.
    //
    // Stripe redelivers events on its own retry schedule and on demand from the Dashboard, so this
    // is an ordinary, expected outcome rather than an error worth alerting on.
    //
    // ⚠️ THE DUPLICATE IS CAUGHT OUTSIDE THE TRANSACTION THAT HIT IT. This used to be an
    // @Transactional(REQUIRES_NEW) method catching the violation inside itself -- but the repository
    // call had already marked that transaction rollback-only, so returning "duplicate" normally then
    // threw UnexpectedRollbackException at commit. Every redelivered event was answered 500, not 200,
    // and Stripe kept retrying it for days (13 times on lower in the 30 days to 2026-11-01). Here the
    // insert's own transaction rolls back and ends inside the template, and the violation is caught
    // after it. StripeWebhookRetryTest's third delivery pins it.
    public boolean recordIfFirstSeen(Long accountId, String stripeEventId, BillingEventType eventType,
                                      String detail) {
        try {
            ownTransaction.executeWithoutResult(status -> repository.saveAndFlush(new BillingEvent(
                    accountId, stripeEventId, eventType, truncate(detail), clock.instant())));
            return true;
        } catch (DataIntegrityViolationException alreadyRecorded) {
            log.info("Ignoring redelivered Stripe event {}", stripeEventId);
            return false;
        }
    }

    /**
     * Undoes {@link #recordIfFirstSeen} for an event whose processing then FAILED, so Stripe's
     * retry of it is processed instead of being answered "already seen" and dropped.
     *
     * <p>Its own transaction, like the claim: the request's transaction is about to roll back (or
     * has answered 503), and this must commit regardless. The failure itself stays recorded --
     * the caller writes a WEBHOOK_REJECTED row with the reason.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void forgetFirstSeen(String stripeEventId) {
        repository.deleteByStripeEventId(stripeEventId);
    }

    private String truncate(String detail) {
        if (detail == null) return null;
        return detail.length() > MAX_DETAIL_LENGTH ? detail.substring(0, MAX_DETAIL_LENGTH) : detail;
    }
}
