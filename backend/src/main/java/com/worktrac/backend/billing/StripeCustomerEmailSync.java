package com.worktrac.backend.billing;

import com.worktrac.backend.membership.AccountMembership;
import com.worktrac.backend.membership.AccountMembershipRepository;
import com.worktrac.backend.membership.AccountRole;
import com.worktrac.backend.outbox.Outbox;
import com.worktrac.backend.outbox.OutboxHandler;
import com.worktrac.backend.outbox.OutboxHandlerProvider;
import com.worktrac.backend.user.EmailChangeBillingEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import java.util.List;

// When an OWNER changes the email their login signs in with, the Stripe customer of each household
// they own follows, so receipts and Stripe's own billing mail reach the address they use now. The
// customer was created with the owner's email (BillingController), and nothing else ever updated it.
//
// Through the outbox, for the reason every external side effect here is: one row per household,
// written inside the email change's transaction, sent only after it commits, retried, and recorded
// (CUSTOMER_EMAIL_SYNCED) whether it worked or not. A change that rolls back touches nothing in Stripe.
//
// Only a customer still carrying the OLD address is moved (StripeService.syncCustomerEmail): a
// household with two owners, or one whose billing email was set in the Customer Portal, keeps theirs.
// Best effort: Stripe being down never stands in the way of the email change itself.
@Component
public class StripeCustomerEmailSync implements OutboxHandlerProvider {

    private static final Logger log = LoggerFactory.getLogger(StripeCustomerEmailSync.class);

    static final String SYNC_CUSTOMER_EMAIL = "stripe.sync-customer-email";

    record Sync(Long accountId, String stripeCustomerId, String oldEmail, String newEmail) {
    }

    private final AccountMembershipRepository membershipRepository;
    private final SubscriptionRepository subscriptionRepository;
    private final StripeService stripeService;
    private final BillingAuditService auditService;
    private final Outbox outbox;

    public StripeCustomerEmailSync(AccountMembershipRepository membershipRepository,
                                   SubscriptionRepository subscriptionRepository, StripeService stripeService,
                                   BillingAuditService auditService, Outbox outbox) {
        this.membershipRepository = membershipRepository;
        this.subscriptionRepository = subscriptionRepository;
        this.stripeService = stripeService;
        this.auditService = auditService;
        this.outbox = outbox;
    }

    // A plain synchronous listener: it runs inside the email change's transaction, so the rows
    // commit or roll back with it (outbox.Outbox).
    @EventListener
    public void onEmailChanged(EmailChangeBillingEvent event) {
        if (!stripeService.isConfigured()) {
            return;
        }
        for (AccountMembership membership : membershipRepository.findByUser_IdOrderByCreatedAtAscIdAsc(event.userId())) {
            if (membership.getAccountRole() != AccountRole.OWNER) {
                continue;
            }
            Long accountId = membership.getAccount().getId();
            subscriptionRepository.findByAccountId(accountId)
                    .map(Subscription::getStripeCustomerId)
                    .filter(id -> !id.isBlank())
                    .ifPresent(customerId -> outbox.enqueue(SYNC_CUSTOMER_EMAIL,
                            new Sync(accountId, customerId, event.oldEmail(), event.newEmail())));
        }
    }

    @Override
    public List<OutboxHandler<?>> outboxHandlers() {
        return List.of(new OutboxHandler<>(SYNC_CUSTOMER_EMAIL, Sync.class,
                sync -> {
                    StripeService.CustomerEmailSync outcome =
                            stripeService.syncCustomerEmail(sync.stripeCustomerId(), sync.oldEmail(), sync.newEmail());
                    auditService.record(sync.accountId(), BillingEventType.CUSTOMER_EMAIL_SYNCED,
                            switch (outcome) {
                                case UPDATED -> "Moved " + sync.stripeCustomerId() + " to the owner's new email";
                                case ALREADY_CURRENT -> sync.stripeCustomerId() + " already had the owner's new email";
                                case LEFT_ALONE -> "Left " + sync.stripeCustomerId()
                                        + " alone: its email was not the owner's old one, so somebody set it on purpose";
                                case CUSTOMER_GONE -> sync.stripeCustomerId() + " is deleted in Stripe; nothing to move";
                            });
                },
                (sync, reason) -> {
                    auditService.record(sync.accountId(), BillingEventType.CUSTOMER_EMAIL_SYNCED,
                            "FAILED to move " + sync.stripeCustomerId() + " to the owner's new email -- update it"
                                    + " in the Stripe Dashboard. Reason: " + reason);
                    log.error("Could not move Stripe customer {} (account {}) to a new email: {}",
                            sync.stripeCustomerId(), sync.accountId(), reason);
                }));
    }
}
