# 2026-12-01 — Both Stripe webhooks were still on the deleted East US apps

## Symptom

Stripe emailed on 2026-11-29: the sandbox webhook to
`worktrac-backend-lower.whitehill-3dc27bb3.eastus.azurecontainerapps.io/api/webhooks/stripe` had
failed 21 times since 2026-11-26 with "could not connect", and would be disabled on 2026-12-05.
Checking the Dashboard turned up the same problem in **live mode**: the production destination
("Prod Huddle Stripe Events") pointed at `worktrac-backend-prod.whitehill-3dc27bb3.eastus...`.

Nothing in the app showed it. Our logs had nothing to show, because no request ever reached us.

## Root cause

The region move (`docs/architecture/region-move.md`, 2026-11-20) checked "what else calls the raw
East US address?" by reading the repo and the docs, and listed Stripe under **"Not downsides"** as
already using the custom domains. Both Stripe destinations were created before `api.huddle.fitness` /
`api.dev.huddle.fitness` existed, using the raw Container Apps hostnames, and were never updated.
The repo had no record of the URLs at all: the billing doc named the Dashboard endpoint only as the
source of `STRIPE_WEBHOOK_SECRET`.

The old apps kept answering after the cutover, so deliveries kept working until they were deleted
on 2026-11-22. Lower scales to zero, which is probably why Stripe's first failure is dated
2026-11-26.

## Impact

- **Lower:** test data only.
- **Production:** live-mode events from about 2026-11-22 until the fix were not delivered. Most of it
  heals on its own:
  - A web purchase is applied by the browser's checkout reconcile, not the webhook.
  - Every subscription-shaped event re-fetches the subscription from Stripe
    (`billing.md`), so the **next** delivered event for a household corrects it.
  - `SubscriptionReconciliationWatchdog` re-asks Stripe about any subscription that is still
    entitled after its paid period ended.

  What does not heal until that household's next event: a plan or band change made in the
  customer portal. The remedy is to **resend the failed deliveries** from the destination's page
  in the Dashboard, oldest first. Replays are safe: V57's unique index on `stripe_event_id` dedups
  them, and subscription events re-fetch the current state, so arriving late or out of order
  doesn't matter.

## Fix

Both destinations edited in place in the Dashboard, so their signing secrets didn't change and no
redeploy was needed:

| Mode | Destination | URL |
|---|---|---|
| Sandbox | Worktrac Lower | `https://api.dev.huddle.fitness/api/webhooks/stripe` |
| Live | Prod Huddle Stripe Events | `https://api.huddle.fitness/api/webhooks/stripe` |

Every other inbound webhook was checked the same day by reading its own console, not the docs:
email delivery (Event Grid, both environments), App Store Server Notifications (both apps, production
and sandbox URLs) and Sign in with Apple (both App IDs). All were already on the `api.*` names.

## Takeaway

- **Before moving or renaming a backend host, check every third-party callback in that service's own
  console**, not in our docs. The list, and where each one lives, is in `region-move.md`'s "Inbound
  webhooks" table.
- A webhook pointed at a host that no longer exists fails silently on our side. The only signal is
  the provider's email. Treat a "webhook delivery issues" email as an incident.
