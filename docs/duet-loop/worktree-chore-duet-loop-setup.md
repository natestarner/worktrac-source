# Setup: the Duet build loop itself

Branch: `worktree-chore-duet-loop-setup` · Worktree: `.claude/worktrees/chore-duet-loop-setup`
Brief allows /deploy-to-lower after a clean round: Nate asked for the deploy directly (2026-12-20)
Migration approved by Nate: none needed

## Plan (as received from Nate, 2026-12-20)
1. Extend `.claude/settings.json` so the usual build, test, git and gh commands run without
   prompts. Keep every existing deny rule.
2. A local-only dev sign-in page listing the seeded test accounts, one-click sign-in. Only the
   API's local Spring profile may turn it on; a CI test fails if it answers under any other
   profile. Lower and prod stay like for like.
3. Make the local seed rerunnable (building on `scripts/seed-local-account.mjs`): Free, Plus, Pro
   (trainer with a client), a household with a member login and a login-free kid, and an admin.
   Local database only.
4. CLAUDE.md: describe this loop; `/deploy-to-lower` may run after a clean round with green CI when
   Duet's brief allows it, otherwise it stays user-triggered.

## Decisions and pushback
- **Merging IS deploying.** `ci.yml`'s `promote-to-lower` runs on every merge to `main`, so "merge,
  then /deploy-to-lower if the brief allows" has no "merge only" branch. Written down as: without
  the brief's permission, stop at green CI and ask Nate.
- **The profile-gate test ships now**, not after Duet's round: it guards a security invariant, not
  UX that moves under test reports.
- **Dev sign-in reuses `AuthService.completeVerifiedSignIn`**, the tail every real sign-in ends in,
  so the session, admin reconcile and household picker under test are the real ones.
- **Its own filter chain** (`DevLoginSecurityConfig`, `@Profile("local")`) rather than another
  permitAll entry in `SecurityConfig`, so nothing lower or production runs changes.
- **Only seeded addresses** (`app.dev-login.email-pattern`, local yml only) are listed or accepted,
  not the thousands of e2e households a local database accumulates.
- **Seed addresses are `nate+seed-*@starner.co`**, not `huddle+...`: the e2e suite's cleanup
  (`TestDataCleanupService`, run after every local e2e suite and by the admin portal) deletes every
  household owned by `huddle+%@starner.co`. Found by the local e2e run on 2026-12-20, which wiped the
  first `huddle+seed-*` set. The local email no-op pattern covers `nate+seed-*`, so registering them
  sends no mail. `nate@starner.co` stays as the history household, as before.
- **The admin's seed password is the e2e suite's** (`admin-table-prefs.spec.ts` and the e2e
  teardown sign in as `nate+huddleadmin@starner.co` with it). Seeding a different one failed both;
  the seed now sets theirs and corrects an older seed's.
- **Settings allowlist**: `gh pr merge` was first left prompting (a merge is a lower deploy); Nate
  asked for it allowed on 2026-12-20. `gh pr merge --admin` and force-pushes stay denied.
- **Frontend route is `import.meta.env.DEV` only**, so production and native bundles don't carry
  the page or its API calls (verified by grepping `dist/`).

## Out of scope (flagged, not built)
- A Playwright spec for `/dev-login`: it's a dev tool, not a user-facing feature. Add one if Duet
  wants the page itself guarded.
- A second Pro client to test privacy between clients (the plan said "a client").

## Seeded for testing
See the header of `scripts/seed-local-account.mjs`.

## Rounds
(none yet)

## Status
Nate asked to deploy to lower on 2026-12-20, before Duet's round.
