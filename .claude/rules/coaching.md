---
paths:
  - "backend/src/main/java/com/worktrac/backend/account/**"
  - "backend/src/main/java/com/worktrac/backend/membership/**"
  - "backend/src/main/java/com/worktrac/backend/exercise/**"
  - "frontend/src/utils/accountVocab.js"
  - "frontend/src/hooks/useAccountAccess.js"
  - "frontend/src/components/settings/AppSettingsTab.jsx"
  - "backend/src/main/java/com/worktrac/backend/checkin/**"
  - "backend/src/main/java/com/worktrac/backend/routine/**"
  - "backend/src/main/java/com/worktrac/backend/reminder/**"
  - "frontend/src/components/roster/**"
  - "e2e/tests/pro-private-clients.spec.ts"
---

# Coaching tiers: Pro now, Team next

Both are the same shape with different switch positions; this file keeps Team an addition. Each rule's
full story and tests are under the same heading in `docs/architecture/coaching-reference.md`: **read that
section before changing what a rule protects.**

## The role ladder

| Role | Sees | Writes | Settings & billing |
|---|---|---|---|
| `OWNER` | everyone | everyone | yes |
| `MANAGER` | everyone | everyone **except the owner's own person** | **no** |
| `MEMBER` | self, or everyone (`members_see_everyone`) | self only | no |

- A private client is `MEMBER` with `members_see_everyone = false`, not a new role. The assistant is
  `MANAGER`, never `COACH`: Team's OWNER is the coach.
- Only the owner assigns `MANAGER`, to an ACTIVE login (`setRole`). Promoting needs
  `PlanFeature.MANAGER_ROLE`; demoting never does. Invitations always create a `MEMBER`.
- **A manager never holds** `WRITE_ACCOUNT_OWNER`, `REMOVE_PEOPLE`, `ASSIGN_ROLES` or
  `EXPORT_ACCOUNT_DATA`. The owner's-person check lives only in `PersonService`.
- **⚠️ `MANAGER`'s permissions are enumerated**: decide each new `Permission` in `PermissionMappingTest`.
- An assistant who trains takes a client place (`billing.md`).
- **The client's `isOwner` is `!isMember && !isManager`**; subtract any new non-owning role there.

## Member visibility

| Tier | Default | Can change it? |
|---|---|---|
| Free / Plus | everyone sees everyone | **No** (409): a promise to the family |
| Pro | private | Yes, `OWNER` only |
| Team *(next)* | everyone | Yes |

- Pro turns private on the transition INTO the tier only (`Subscription.setPlan`), so a chosen Shared
  survives renewals.
- **`PUT /api/account/member-visibility` is the only way to turn sharing ON**, with the plan gate in the
  service (409).
- **⚠️ A downgrade never turns sharing back on.**

## ⚠️ Exercises and tags are account-wide, so names can leak

- **Filter the READ, never refuse the write**: a 403 on a create discards every set behind it.
- Scope the dedup lookup the same way. `seesWholeCatalogue(access)` is the one predicate.
- **Every route taking an exercise id applies `ExerciseVisibility`** (404).
- **A private client's tag list is the tags they made, those on their own exercises and routines, and the
  workout types** (`TagRepository.findVisibleToMember`), never a staff member's for being staff's.
- **Any new account-wide collection must answer first: can a private client's own text reach a sibling
  through this?** It needs its own test; person-level privacy tests don't cover it.

## Vocabulary

| Plan | account | owner | member | manager | group |
|---|---|---|---|---|---|
| Free / Plus | household | household owner | family member | trusted member | family |
| Pro | practice | trainer | client | assistant | group |

`AccountVocab.forPlan` is the only place a tier becomes a noun, read through `accountVocab.js`. It is
presentation, never authority. Missing keys fall back to the family nouns.

## Check-ins

- **⚠️ "Staff" means `WRITE_OTHER_PEOPLE`, never `VIEW_OTHER_PEOPLE`**, which every family member holds.
- One query filters private entries (`findVisibleTo`). Never add a "find all for person".
- A person can't hide an entry from themselves: force it, don't refuse. An empty entry is a 400 from the
  service (a 500 would wedge the outbox). Deleting someone else's is a **404**.
- Only the menu entry is Pro-only; the route isn't gated by plan, and it shows to every role.
- **Never label it "note"**: "standing note", "Note for this session" and "Step note" already exist.

## Reminders (`reminder/`, Pro)

- The roster's bell and Copy to's "Let them know" go to the client's OWN login: a push, else an email, never
  both (`PushDelivery`, shared with routine invitations). No login, nothing to send.
- **⚠️ The limit is per client, never per trainer**: a reminder every 20 hours, a "new routine" an hour. It
  is claimed on `account_memberships` (V174) by one UPDATE, inside the transaction that queues the message.
- **Only the client sets their off switch** (`/api/trainer-messages` takes no person id). It covers both.
- What the roster says about reminders is for staff (`WRITE_OTHER_PEOPLE`): a Shared client reads it too.
- **"Let them know" never fails a copy**, and a copy without the flag tells nobody.
- No words the trainer typed: that is messaging, which needs its own decision.
- The preview in `RemindClientModal` repeats the server's words; a test compares them.

## The promises that do not move

- *"They cannot see or set your password."* Verbatim everywhere (`member-access.md`).
- **Export is free on every tier.** Never write that a client can "take it with them": import needs a
  paid plan.
- Revoking a login destroys no training. Deleting a trainer's account deletes the clients' data, so the
  confirm names the client count.

## Adding Team

`BillingPlan.features()` and `AccountVocab.forPlan()` are exhaustive switches with **no default**, so the
build stops until someone decides. Never add a default. `planCopy.test.js` does the same on the client.
Only result approval is new; nothing in Pro may foreclose it.
