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

## Seeded for testing

## Rounds

## Status

Critique sent Dec 21; waiting on Duet's answers and Nate's call on the P3 migration.
