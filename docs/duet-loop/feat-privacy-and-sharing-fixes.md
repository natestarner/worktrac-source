# Loop 3: privacy fixes and sharing follow-ups

Branch: `feat-privacy-and-sharing-fixes` · PR: (draft, see the PR list) ·
Worktree: `.claude/worktrees/feat-privacy-and-sharing-fixes`
Brief allows /deploy-to-lower after a clean round: yes
Migration approved by Nate: yes, one (Dec 21, "Option 1, migration"): V157, `contact_messages.user_id`
and `import_batches.created_by_user_id` made nullable, and (Dec 21, "Yes, fold them into V157") the
exercises / tags creator-stamp foreign keys dropped.

## Plan (as received, Dec 21, 2026)

Duet's brief (this session's first message) and the plan doc
https://claude.ai/artifact/XL2RqFjwu8ycsPDgqX81YK ("Huddle build loop 3: privacy fixes and sharing
follow-ups", checked against main 02da5c8). Items P1-P4 (privacy) and S1-S3, S5-S7 (sharing); S4
dropped as by design. Privacy policy wording OK'd by Nate Dec 21.

## What main has (checked at 02da5c8)

- P1: five copies of `requireVisibleExercise` that check only "global or this account"
  (`ExerciseService`, `PersonExerciseService`, `WorkoutSetService`, `SessionExerciseNoteService`,
  `RoutineService#resolveVisibleExercises`), plus the picker's own filter
  (`PersonExerciseService#listForPerson`). Stats routes and the AI connector are person-scoped or read
  the scoped catalogue, so they leak nothing new.
- P1: a trainer can put client A's custom exercise into client B's data (Copy to of A's routine to B,
  or logging a set for B with it). Both are trainer-authorised, and B's picker already shows it.
- P3: foreign keys to `users` that are NO ACTION and NOT NULL: `contact_messages.user_id` (V51) and
  `import_batches.created_by_user_id` (V53). Nullable NO ACTION: `exercises`/`tags.created_by_user_id`
  (V68), `routines.created_by_user_id` (V138), `membership_invites.invited_by_user_id` (V71),
  `ai_connections.user_id` (V122). CASCADE / SET NULL: identities, login days, push devices, email
  changes, creators, program assignment, check-ins.
- P3, pre-existing: `AccountDeletionService`'s reap of member logins would fail the same FKs for a
  login removed earlier from ANOTHER household where it made exercises, imported or wrote to support.
- P4: `registration_events` holds every email event, not only sign-ups. Its readers look back at
  most 30 days (admin Activity), 24 hours (dispatch watchdog) or 1 hour (email cap). Admin Activity's
  "households created" counts its CONFIRM_SUCCESS / SOCIAL_SIGN_UP rows.
- P2: members can't open /app/billing (`RoleGate who="owner"`); `subscription.status` and the other
  fields are read only by `BillingTab` and the owner's `DeleteAccountModal`.

## Decisions and pushback

- Dec 21: critique and questions sent to Duet (via Nate: this session has no project
  `send_message` tool).
- Dec 21, Duet's answers (relayed by Duet's session, with Nate's own "Option 1, migration"):
  - P3: migration (a). **V157 makes `contact_messages.user_id` and `import_batches.created_by_user_id`
    nullable; the only migration approved.** Exercises, tags, routines and invites are nulled in
    code. One confirmation sentence for every login. Delete at Remove plus a nightly sweep (backfill,
    expired invites), admins excluded. "One config value" = an on/off switch for the rule.
  - P1: catalogue OR already in the person's own sets / routine steps; everything else 404, rename
    included; "Added by" blank where reached only through their own data. The unlikely offline case
    (a set queued against a never-used exercise while the practice turns Private) is accepted.
  - P2: plan + status; every other field empty, same shape.
  - P4: blank email and IP on account deletion (and on a P3 delete); delete rows after 90 days.
  - S3: last seen, then updated. S5: match on `sourceShareCode`. S1, S2, S6, S7 as briefed.
- Dec 21, found while building P3: nulling a deleted client's creator stamp would show their custom
  exercises and tags to every client of a private practice (an unstamped row is visible to all,
  V67). Nate (Dec 21): "Yes, fold them into V157". **V157 also drops FK_exercises_created_by_user and
  FK_tags_created_by_user**, so the stamp keeps the deleted login's id (never reused); nothing reads
  the user behind it. Contact messages and import batches are @ManyToOne, so those two are nulled.

## Out of scope (flagged, not built)

- The Explore gallery is still cached a minute per replica (`ExploreService`), so S3's "asked again
  on open" shows a change within that minute, not instantly.
- A copy is recognised by its source's live link code only while the source is shared: once the
  sharer stops sharing, an old copy falls back to name matching (S5).

## Seeded for testing

`scripts/seed-local-account.mjs` (rerunnable). Password `password` for every seed login.

| Login | What it is |
|---|---|
| nate+seed-pro | Riley, a Pro trainer, private clients |
| nate+seed-client | Casey, client; own exercise "Casey's Rehab Shoulder Raise" |
| nate+seed-client2 | Jordan, client; own exercise "Jordan's Knee Rehab Step-Up" |
| nate+seed-removable | Morgan, client in no other household (removing the login deletes it; rerun the seed to get it back) |
| nate+seed-twohouse | Taylor, Riley's client and a member of Pat's household |
| nate+seed-invited | Quinn, Riley's client, with an invitation waiting from Pat's household |
| nate+seed-plus | Pat; Pat's Push Day shared by link |
| nate@starner.co | Nate; "Cues Circuit" (timed, step notes) and "Pat's Pushes" (Pat's Push Day added from its link, renamed) |
| (sign-up records) | nate+seed-signup-records: one record 120 days old, one 10 days old |

## Rounds

### Round 1 (Dec 21)

Built: P1-P4 (backend 039cab3c), S1-S3, S5, S6 and P3's client copy (6d0e0660), S7 (68398179),
rules and docs (c2e36458), seed (d82dd0d5). Compile-only, as the loop asks: backend test-compile,
frontend lint + build, the help export regenerated. API spot check: Jordan renaming Casey's exercise
by id is a 404 "We couldn't find that exercise"; her own, 200; a client's subscription summary is
plan + status only, the owner's is whole.

S7, what was found:
- **parity-routine-builder [pinned-offline]** (lower run 50715936536, and the Dec 18 WebKit
  nightly): not the app. The test's "Go back online" helper returned at the click, but the banner
  unpins only after its reachability check answers. The next step reloaded the page, which killed
  that check, so the app came back still pinned and Save was refused offline. The helper now waits
  until the pin is off.
- **The second flaky test on main:** `modal-keyboard-hold` "a dialog whose content grows grows
  downward" in WebKit, 3 of the last 5 nights (Dec 17, 18, 20), always "the sampler must have run"
  with exactly 3 frames. Also the test: the nightly WebKit runner draws few frames, and the guard
  counted them. It now asks that the samples cover the dialog before and after it grew.
- Also seen, not acted on: `family-routines` "last time's group is ticked" flaked Dec 17-18 and not
  since (its fix landed Dec 18); everything else flaked at most once in 5 nights.

### Round 2 (Dec 21)

Duet's round 1: P1-P3, the offline set, S1, S2, S5, S6 pass; S3 fine. Fixed (c5c2d1a6):
- F1: the revoke email's SENT row (and the household-deleted email's, the same leak) is written with
  no address when that login was deleted. Checked locally: removing Morgan leaves no row with the
  address, and the SENT row reads `[]`. Not changed: the email outbox row keeps the address until
  its 30-day SENT clean-up (admin-only, needed to send; not on Activity).
- F2: "If a client leaves you" says to export before the login is removed.
- F3/F4: the page's step note is the builder's muted small line, full width under the step row.
- F5: the share preview keeps a note's line breaks.
- F6: a practice's dialog and email say "practice"; dialog, handbook and email all say "its email
  address, password and Apple or Google sign-in".

Seed added: Alex (nate+seed-assistant, Riley's assistant, "Alex's Band Pull-Apart"); Sky's Studio
(nate+seed-pro2, Shared) with Drew (nate+seed-sharedclient) and Eli; a Free household
(nate+seed-paused-owner) whose member Pax (nate+seed-paused) is paused. Morgan, Taylor and Quinn
reseeded.

Round 2 PASSED at 9f21864 (Dec 21). Four lows folded into step 7, no new round.

### Step 7 (Dec 21)

Lows:
1. Admin Activity draws a blank address as *deleted login*.
2. Help says "History → Export data", like the rest of Help.
3. Help's members' table: "Yes, any time while you have a login, at no cost".
4. From 600px wide, a step note starts under the exercise name (phone: full width, as before).

Tests added:
- `LoginRemovalTest` (new): removal deletes the login and keeps the person, history and exercise;
  another household keeps it; a waiting invite keeps it until it expires, then the sweep deletes
  it; an admin is never deleted; sign-up records lose address and IP; records past 90 days are
  pruned, newer ones kept.
- `MemberPermissionsTest`: a private client gets 404 on another client's exercise (rename,
  favorite, log a set) and can use staff's; in a Shared practice one client uses another's (the
  case Duet couldn't test with one client login); an exercise already logged stays usable when the
  practice turns private; a member's subscription read names the plan and nothing about payment.
- `RegistrationEmailEventListenerTest`: F1, both emails, success and failure. Red without the fix
  (3 of the 4 fail; the fourth checks a kept address).
- Unit: Activity label, step note under its row, practice wording in the remove confirm.
- e2e: `routine-step-note.spec.ts` (phone and iPad; the iPad case fails without the indent),
  `member-invite.spec.ts` asserts the remove dialog's deletion sentence.
- `AiConnectFlowTest` updated: a removed login's AI connections go with the login, so the sweep
  finds none. The expected `TestDataCleanupSweepTest` change was not needed.

Suites (local): backend 1,580 / 0 failures; frontend 4,561 passed, lint clean, build ok; e2e 698
passed + the new spec (6/6 on repeat); service-worker suite 7 + 1 passed; guard scripts pass.

## Status

Step 7 done locally. Next: CI on #730, then squash-merge (deploys lower) and report lower's result.
