# Loop 2: sharing by link and Explore

Branch: `feat-routines-sharing-explore` · PR: (draft, see below) ·
Worktree: `.claude/worktrees/feat-routines-sharing-explore`
Brief allows /deploy-to-lower after a clean round: yes
Migration approved by Nate: yes, the four listed (Nate, Dec 20, in Duet's brief): V153 routines
columns, V154 routine_exercises.source_step_id, V155 creators, V156 routine_gallery. Add only.

## Plan (as received, Dec 20, 2026)

Duet's brief (this session's first message) and the "Loop 2" sections of the build plan,
https://claude.ai/artifact/B86xf6ABJsbj69rEHeaLwh ("Loops 2 and 3 at a glance", "Loop 2
acceptance checklist", "Brief for Claude Code, loop 2"). Hand-off phases 2 and 4: Share / Stop
sharing, the public /r/{code} page, Add with the adder's own exercises, the link kept through
sign-in and sign-up, app links, the Explore tab, the admin Show in Explore switch, the Huddle login
setting, Help. Folded in: (a) wake Duet's project when waiting, (b) report a round on green
required checks, (c) the two lower retries after loop 1.

## What main has (checked at 34cdfb1)

- Routines are hard-deleted (`RoutineService#delete`), so a deleted routine's link is gone with it.
- `Person` has one free-text `name`; there are no first/last name fields.
- "Paused" exists only as `MembershipStatus.PAUSED_PLAN`: a non-owner login in a household whose
  plan lost member logins. Owners never pause.
- `findVisibleByNameAndTrackingType` sees the whole household catalogue; `ExerciseService`'s dedup
  lookup is scoped like the catalogue (private Pro members see only their own).
- Social sign-in on the web is popup / Google's rendered button, natively the plugin's sheets: no
  page leaves the tab. The sign-up email code is typed in the same tab. But `RegisterPage` and
  `ConfirmEmailPage` always go to /app/log; only `LoginPage` reads `takeAfterSignIn`.
- AASA has one details entry holding both app ids. `appLinks.js#appPathForUrl` already passes any
  path on app.huddle.fitness / app.dev.huddle.fitness through, so /r/ needs no routing code.
- `lib/framePhoto.js` does not exist on main or any branch.
- The tab bar has five tabs (Log, History, PRs, Routines, Trends).
- Timed and family routines are released (`EarlyAccessFeature`, released=true): copying a timed
  routine across households turns nothing on that isn't already on for everyone.

## Decisions and pushback

- Dec 20: critique sent to Duet (via Nate: this session has no `resolve_project_session` /
  project `send_message` tools). Waiting on answers before building.

## Out of scope (flagged, not built)

- Link previews for /r/{code} (loop 3).
- Creator updates screens (loop 3); loop 2 only stores version, source routine/version/steps.

## Seeded for testing

(after the build)

## Rounds

(none yet)

## Status

Critique sent Dec 20; waiting on Duet. Investigating (c) meanwhile.
