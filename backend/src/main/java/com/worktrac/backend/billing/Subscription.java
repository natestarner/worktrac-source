package com.worktrac.backend.billing;

import com.worktrac.backend.account.Account;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

// One row per account (accounts is the billable entity -- one household, one login, many people,
// no seats). See V56 for the schema and why account_id is UNIQUE.
//
// This holds what STRIPE said. It deliberately carries no "is_plus" column: entitlement is derived
// from status + currentPeriodEnd + comped by SubscriptionService.isPlus, which is the only place
// that question is answered. Adding a stored flag here would turn four correct cases (past-due
// grace, cancelled-but-paid-through, clock-based expiry needing no webhook, comped) into four
// things to keep in sync.
@Entity
@Table(name = "subscriptions")
public class Subscription {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "account_id", nullable = false)
    private Account account;

    @Column(name = "stripe_customer_id", length = 255)
    private String stripeCustomerId;

    @Column(name = "stripe_subscription_id", length = 255)
    private String stripeSubscriptionId;

    @Column(name = "stripe_price_id", length = 255)
    private String stripePriceId;

    @Enumerated(EnumType.STRING)
    @Column(name = "billing_plan", nullable = false, length = 20)
    private BillingPlan plan = BillingPlan.FREE;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 30)
    private SubscriptionStatus status = SubscriptionStatus.FREE;

    @Enumerated(EnumType.STRING)
    @Column(name = "billing_interval", length = 10)
    private BillingInterval billingInterval;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "current_period_end")
    private Instant currentPeriodEnd;

    @Column(name = "cancel_at_period_end", nullable = false)
    private boolean cancelAtPeriodEnd;

    // Grants a paid tier with no Stripe object behind it -- how a household is given a paid plan
    // outright, without coupon codes and without a card prompt.
    //
    // Written by exactly one class in production: CompGrantService, reached from the admin portal
    // (TestSupportController is its non-production twin, and does not exist as a bean outside
    // local/lower). applyStripeState never touches this column or comped_plan, which is what lets a
    // comp outlive a webhook about a lapsed card.
    @Column(nullable = false)
    private boolean comped;

    // WHICH tier a comp grants. Null means PLUS, which is what every comp meant before Pro existed
    // and what the retired COMPED_EMAILS path always granted -- so V75 needed no backfill, and rows
    // predating the admin portal still read correctly.
    //
    // It is a separate column rather than reusing billing_plan because the two answer different
    // questions: billing_plan is a cache of what the household is entitled to RIGHT NOW, rewritten
    // by applyStripeState on every Stripe event, while this is the standing grant a comp confers.
    // Folding them together would mean a Stripe webhook for a lapsed card could overwrite the comp
    // that is meant to outlive it.
    @Enumerated(EnumType.STRING)
    @Column(name = "comped_plan", length = 20)
    private BillingPlan compedPlan;

    // Why this household was comped, in the granting admin's own words. Null for every row granted
    // before the admin portal existed, and for a grant whose note was left blank.
    //
    // ⚠️ The REASON only. Who granted it and when are audit facts and live in billing_events
    // (COMP_GRANTED / COMP_REVOKED); putting them in a mutable column on this row would make the
    // audit trail editable by the next grant. See V80.
    @Column(name = "comp_note", length = 200)
    private String compNote;

    // How many CLIENTS this subscription is licensed for, from the band that was bought. Null for
    // every household tier (they have no seats) and for an unlimited band.
    //
    // ⚠️ Derived from the Stripe price on every applyStripeState, never set directly -- same rule
    // billing_plan follows, and for the same reason: two writers for one fact is how they drift.
    @Column(name = "client_seats")
    private Integer clientSeats;

    // NULL until the welcome-to-Plus email has gone out; set exactly once. This IS the idempotency
    // mechanism -- SubscriptionService.applyStripeState only sends that email while this column is
    // still null, so a redelivered webhook or a later renewal can never trigger a second one. See
    // .claude/rules/billing.md.
    //
    // updatable = false: SubscriptionRepository.claimPlusWelcome is the ONLY writer. Concurrent
    // webhooks each hold this entity loaded with a null here, and Hibernate rewrites every mapped
    // column on update, so a losing transaction's flush would put its stale null back over the
    // winner's claim and re-arm the email for the next event.
    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "plus_welcome_sent_at", updatable = false)
    private Instant plusWelcomeSentAt;

    // Who writes this row: Stripe or an app store (V105). Exactly one source bills a household at a
    // time -- see SubscriptionService.applyStoreState and billing.md ("Who bills a household").
    // Null on a row nothing has ever billed.
    @Enumerated(EnumType.STRING)
    @Column(name = "billing_source", length = 20)
    private BillingSource billingSource;

    // The household's token for store purchases (Apple appAccountToken, Google obfuscatedAccountId).
    // Created once, on the first prepare, and never changed: renewals years later still carry it.
    @JdbcTypeCode(SqlTypes.UUID)
    @Column(name = "store_account_token")
    private java.util.UUID storeAccountToken;

    // The store's stable id for the subscription (Apple: originalTransactionId). Kept after the
    // subscription lapses, so a resubscribe from the phone's Settings still finds this household.
    @Column(name = "store_subscription_id", length = 512)
    private String storeSubscriptionId;

    @Column(name = "store_product_id", length = 100)
    private String storeProductId;

    @Enumerated(EnumType.STRING)
    @Column(name = "store_environment", length = 20)
    private com.worktrac.backend.billing.store.StoreEnvironment storeEnvironment;

    // The one-purchase-at-a-time claim. Written ONLY by SubscriptionRepository's conditional UPDATEs
    // (claimStorePurchase / releaseStorePurchase), never through the entity -- updatable = false for
    // the reason plus_welcome_sent_at is: a stale flush would put an old value back over a claim.
    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "store_purchase_started_at", insertable = false, updatable = false)
    private Instant storePurchaseStartedAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @JdbcTypeCode(SqlTypes.TIMESTAMP)
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Subscription() {
    }

    // Timestamps are passed in rather than set from Instant.now() in a @PrePersist, unlike the
    // older entities here: every write to this table happens in a service that already holds the
    // injected Clock, and billing state is exactly the kind of time-dependent logic that has to be
    // driveable by MutableClock in tests. See .claude/rules/backend-core.md.
    public Subscription(Account account, Instant now) {
        this.account = account;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public Long getId() {
        return id;
    }

    public Account getAccount() {
        return account;
    }

    public String getStripeCustomerId() {
        return stripeCustomerId;
    }

    public void setStripeCustomerId(String stripeCustomerId) {
        this.stripeCustomerId = stripeCustomerId;
    }

    public String getStripeSubscriptionId() {
        return stripeSubscriptionId;
    }

    public void setStripeSubscriptionId(String stripeSubscriptionId) {
        this.stripeSubscriptionId = stripeSubscriptionId;
    }

    public String getStripePriceId() {
        return stripePriceId;
    }

    public void setStripePriceId(String stripePriceId) {
        this.stripePriceId = stripePriceId;
    }

    public BillingPlan getPlan() {
        return plan;
    }

    /**
     * Records the tier, and on the way INTO a tier with private members, makes them private.
     *
     * <p>⚠️ <b>Pro defaults to Private, and this is the one place that makes it so.</b> The column
     * defaults to 1 (the family answer), so without this a household that became Pro kept
     * "clients see each other" until the trainer found the toggle -- the opposite of what billing
     * promises. Every path that changes a tier (Stripe, the App Store, a comp, test support) comes
     * through here, which is why the rule lives here rather than in each of them.
     *
     * <p>Only on the TRANSITION (a tier without the feature to one with it), so a trainer who chose
     * Shared keeps it across renewals and band changes. A lapse records FREE, so coming back to Pro
     * after one lands on Private again -- the safe direction. Nothing here ever turns sharing ON:
     * that stays the owner's toggle ({@code AccountService.setMemberVisibility}).
     */
    public void setPlan(BillingPlan plan) {
        boolean hadPrivate = this.plan != null && this.plan.has(PlanFeature.PRIVATE_MEMBERS);
        if (plan != null && plan.has(PlanFeature.PRIVATE_MEMBERS) && !hadPrivate && account != null) {
            account.setMembersSeeEveryone(false);
        }
        this.plan = plan;
    }

    public SubscriptionStatus getStatus() {
        return status;
    }

    public void setStatus(SubscriptionStatus status) {
        this.status = status;
    }

    public BillingInterval getBillingInterval() {
        return billingInterval;
    }

    public void setBillingInterval(BillingInterval billingInterval) {
        this.billingInterval = billingInterval;
    }

    public Instant getCurrentPeriodEnd() {
        return currentPeriodEnd;
    }

    public void setCurrentPeriodEnd(Instant currentPeriodEnd) {
        this.currentPeriodEnd = currentPeriodEnd;
    }

    public boolean isCancelAtPeriodEnd() {
        return cancelAtPeriodEnd;
    }

    public void setCancelAtPeriodEnd(boolean cancelAtPeriodEnd) {
        this.cancelAtPeriodEnd = cancelAtPeriodEnd;
    }

    public boolean isComped() {
        return comped;
    }

    public BillingPlan getCompedPlan() {
        return compedPlan;
    }

    public void setCompedPlan(BillingPlan compedPlan) {
        this.compedPlan = compedPlan;
    }

    public String getCompNote() {
        return compNote;
    }

    public void setCompNote(String compNote) {
        this.compNote = compNote;
    }

    public Integer getClientSeats() {
        return clientSeats;
    }

    public void setClientSeats(Integer clientSeats) {
        this.clientSeats = clientSeats;
    }

    public void setComped(boolean comped) {
        this.comped = comped;
    }

    public Instant getPlusWelcomeSentAt() {
        return plusWelcomeSentAt;
    }

    public void setPlusWelcomeSentAt(Instant plusWelcomeSentAt) {
        this.plusWelcomeSentAt = plusWelcomeSentAt;
    }

    public BillingSource getBillingSource() {
        return billingSource;
    }

    public void setBillingSource(BillingSource billingSource) {
        this.billingSource = billingSource;
    }

    public java.util.UUID getStoreAccountToken() {
        return storeAccountToken;
    }

    public void setStoreAccountToken(java.util.UUID storeAccountToken) {
        this.storeAccountToken = storeAccountToken;
    }

    public String getStoreSubscriptionId() {
        return storeSubscriptionId;
    }

    public void setStoreSubscriptionId(String storeSubscriptionId) {
        this.storeSubscriptionId = storeSubscriptionId;
    }

    public String getStoreProductId() {
        return storeProductId;
    }

    public void setStoreProductId(String storeProductId) {
        this.storeProductId = storeProductId;
    }

    public com.worktrac.backend.billing.store.StoreEnvironment getStoreEnvironment() {
        return storeEnvironment;
    }

    public void setStoreEnvironment(com.worktrac.backend.billing.store.StoreEnvironment storeEnvironment) {
        this.storeEnvironment = storeEnvironment;
    }

    public Instant getStorePurchaseStartedAt() {
        return storePurchaseStartedAt;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Instant updatedAt) {
        this.updatedAt = updatedAt;
    }
}
