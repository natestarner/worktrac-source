---
paths:
  - "backend/src/main/java/com/worktrac/backend/billing/**"
  - "frontend/src/components/billing/**"
  - "frontend/src/api/billing.js"
---

# Billing invariants

Each rule's full story and tests are under the same heading in
`docs/architecture/billing-reference.md`: **read that section before changing what a rule protects.**
Narrative: `docs/architecture/billing.md`. In-app purchase: `docs/in-app-purchase-plan.md`.

`accounts` is the billable entity, with exactly one `subscriptions` row each (V56). Tiers: Free, Plus,
Pro (client bands), Team (planned). Household tiers have no seats; Pro is licensed by client count.
Never build on an old `pro` spelling that means Plus. Don't "finish" Team's inert seams early.

## Ask for a FEATURE, never a tier

| Question | Answered by |
|---|---|
| Is this subscription paying? | `SubscriptionService.isEntitled` |
| Which tier? | `SubscriptionService.entitledPlan` |
| Does the tier include X? | `BillingPlan.features()`, through `has(accountId, PlanFeature)` |

- **`BillingPlan.features()` is the only place that branches on a tier.** FREE's set is empty: never
  list something Free already gets.
- `PlanFeature.DATA_IMPORT` (plan) and `Permission.IMPORT_DATA` (login) are different; check both.
- An entitled row with no tier reads as the LOWEST PAID tier, never FREE.
- The client's copy (`planFeatures.js`) drives chrome only and is pinned to the server's.
- **⚠️ The tier comes from the PRICE** (`skuForPriceId`). An unrecognized price KEEPS the row's tier.
  Seats are written in the same place.
- Unknown plan names on the client: `planIncludes` fails open, `isPaidPlan` counts them paid but a
  missing plan not, `PlanBadge` renders nothing.

## Entitlement is DERIVED, never stored

`isEntitled = status ∈ {ACTIVE, TRIALING, PAST_DUE} OR (CANCELED AND current_period_end > now) OR comped`

- No `is_plus` column, and no status comparisons at call sites. `isPaying` is the named sub-question.
  `billing_plan` is a cache; `entitledPlan` is the authority.
- A missing subscription row means FREE, never an error.
- **Clamping is server-side**; the client's plan never gates anything.

## No billing state may ever destroy workout data

- The Free window is a **read filter only**: never in a migration, job or delete. Downgrade then
  upgrade returns identical rows.
- **PR detection uses full history even on Free**; only display is clamped. A routine's page clamps its
  runs, never the count.
- **The window must SAY it is clamping**, through `HistoryWindowNotice.jsx` only (a line
  over the list, the offer once at the end of History, a box in empty screens; never dismissible), from
  `GET /people/{id}/history-window`. The client never computes the window. Unknown plan, unanswered
  query or zero count render nothing.
- **Copy says what the person HAS**: "show the last 90 days", never "hidden", "locked", "removed". The padlocks
  after an upgrade (`PlusCelebration.jsx`) are a picture Nate chose; its words don't say it either.
- `PastSessionModal` warns, never blocks. `HistoryWindowModal` opens only from an explicit tap.
- **`historyWindow` stays in the offline warm** (`offlineCacheWarm.js`), or a clamped screen looks
  complete offline.
- **A plan can pause a LOGIN** (`PAUSED_PLAN`), never data. A paused member reaches only
  `/api/auth/me`, `/api/billing/subscription` and the export of their own profile. Nothing is revoked, queued work is
  suspended (`MEMBER_LOGIN_PAUSED`), and an OWNER is never paused.

## Pro bands

- `PlanSku` is the catalog and **its enum name IS the config key** (repo secrets,
  the deploy workflow and `backend-env.json`). The client never sends a price id;
  an unsold combination is a 400.
- `isConfigured()` and `sells(plan)` are separate. A blank env var is unconfigured. Unsold here: 503.
- **⚠️ A band limits ADDING, never revokes.**
- **⚠️ The owner is the only free person**: the ceiling is `clientSeats + 1`, and `clientCount` (people
  minus one) must match it exactly. Assistants count.
- Unlimited is `null` in `clientLimit()`, never a sentinel. Seats are reported only while in force.
- `comped_plan` null means PLUS and is separate from `billing_plan`.

## Comps come from the admin portal (`CompGrantService`, the only production writer)

Refused (409) while anything is paying. No `PlusUpgradedEvent`. Revoke recomputes, never clamps to
FREE. `comp_note` is only the reason; who and when live in `billing_events`.

## Stripe

- **`StripeService` is the only class importing `com.stripe.*`**; tests use `@MockitoBean`.
- **Never trust an account id from a request or payload alone.**
- **Re-fetch the subscription on every event**; never apply the delivered payload (order isn't
  guaranteed).
- **Attribute webhooks from the signed RAW JSON**, never `getObject()`
  (`StripeWebhookAttributionTest`).
- **The unique index on `stripe_event_id` IS the idempotency.** No check-then-insert.
- Unconfigured answers an explicit 503. Unverified posts go through `recordUnverified` (capped);
  verified events never do.
- **The Plus welcome email is claimed atomically** (`claimPlusWelcome`); the column is
  `updatable = false`. Never for a comp.
- Billing writes are gated, never queued. `loadStripe()` is lazy, inside the gated action. Navigation
  such as `PlanBadge` is not gated.
- **`BillingTab`'s reconcile effect must NOT use a `cancelled` cleanup flag** (StrictMode discards
  every checkout); `reconciledRef` owns dispatch. The URL strip runs only while `onScreenRef`.
- `PLAN` and `INTERVAL` are reserved in T-SQL: prefix, don't bracket.
- **Deleting an account** clears `contact_messages`, `subscriptions`, `billing_events` before
  `accounts` (also in `TestDataCleanupService`); the Stripe cancel is an outbox row delivered after
  commit. Keep that order.

## App stores

In the app, the only way to pay is the app's store. `billing_source` says who bills; everything else
reads `entitledPlan`.

- **⚠️ One source at a time, and the one we can't cancel (Apple) wins** (`resolveOverlap`).
  `applyStripeState` never writes over a paying store row.
- Store messages are re-fetched, never applied. Attribute by the store's id, then the household token,
  **never by whoever is signed in**. Prepare refuses entitled households and claims for 10 minutes.
- Accept sandbox AND production everywhere (App Review buys in sandbox). Failing to reach Apple is a
  503, never a rejection. Read each environment on its own.
- Only a signed-in OWNER's sync may adopt a purchase naming no household, never into an entitled one.
- Keep `StoreNotificationRecovery`: Apple's sandbox sends each notification once.
- A subscription belongs to the STORE ACCOUNT, not a household: after an "already subscribed" or a cancel,
  `currentStoreSubscription()` decides what the screen says.
- **Client channels** (`useBillingChannel`): `embedded`, `store`, `none`. The gate lives INSIDE each
  surface. The store prices; no catalog, nothing to buy. On `none`, facts stay and ways to buy go.
- **Finish a transaction only after our 2xx** (`syncAndFinish`), never through the outbox.
- "Managed elsewhere" is a sentence with **no link**. Refunds and cancellations are the store's.
- Keep `/checkout-link` and `/checkout-complete` until the minimum build has In-App Purchase.

## Screens and labels

- **Each upgrade card owns its period**: `interval` (Plus) and `proInterval` (Pro). Never link them.
  Name a band sold at only one interval; never drop it silently.
- "Start with Free, decide later" shows only on arrival with `?intent=`.
- **Two ways to offer Plus, and no third** (Nate, 2026-12-30): a CONTROL only Plus has rests behind `PlusLock` (its own
  name, a lock, "Unlock with Plus", what it is for under it), and workouts Free doesn't show go through
  `HistoryWindowNotice` / `PlusUpsell`. One spot per feature, never over the free part, never a pop-up; **no lock while
  anyone is working out**, at a workout's end, or over anybody's own workouts. An upgrade ends where the lock was tapped.
- The mark (`HuddleMark`) leads phrases naming the product; not in buttons, handbook prose or sentences
  about the person's data. No image wordmark.
- Labels on one screen never contain each other: "Go Plus", "Upgrade to Plus", "See Plus", "Unlock with Plus",
  "About your full history", "Unlock full history", "How Free and Plus differ". "Plus" is inside "Profile": match
  exactly. Pro radios are "Pro monthly" / "Pro yearly".
- **Without `MANAGE_BILLING`, a login gets `withoutBillingDetails()`.** A new `SubscriptionDto` field is
  owner-only by default.
