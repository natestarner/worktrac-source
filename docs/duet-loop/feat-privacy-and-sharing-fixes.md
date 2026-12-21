# Loop 3: privacy fixes and sharing follow-ups

Branch: `feat-privacy-and-sharing-fixes` · PR: (draft, see the PR list) ·
Worktree: `.claude/worktrees/feat-privacy-and-sharing-fixes`
Brief allows /deploy-to-lower after a clean round: yes
Migration approved by Nate: none yet. P3 may need one (see Decisions); asked Dec 21.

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
  `send_message` tool). Waiting on answers before building.

## Out of scope (flagged, not built)

## Seeded for testing

## Rounds

## Status

Critique sent Dec 21; waiting on Duet's answers and Nate's call on the P3 migration.
