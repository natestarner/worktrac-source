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
- Dec 20, Duet's answers (Nate: "Go with all three"):
  - A. Explore is a section at the top of Routines, not a sixth tab.
  - E. Every plan, Free included, can share and Add.
  - Q6. A Pro client can't share a routine their trainer assigned (`RoutineService#mayShare`).
  - B. A second Add opens the copy they have ("Already in your routines."); Copy to... still makes
    another.
  - C. A new account from a link holds the welcome and tour until Add (`deferOnboarding` while on
    /app/shared/; AppShell lifts it when they leave).
  - D. The copy keeps the original name. F. iOS share sheet with Copy link beside it.
  - framePhoto.js was a mistake: the cover is `object-fit: cover` on the creator's focus point.
  - Agreed as proposed: AASA /r/* plus an appLinks test, ExerciseService's dedup, the return path
    read on register and confirm-email, "Pat S.", own routines only, the Huddle login on the
    creators row set on the admin page, Explore by share codes, one page with two doors (/r/:code,
    /app/shared/:code), the link URL from the API.
  - Lower's Huddle login: john.bobward+huddle@gmail.com, set by Duet after merge. Prod stays empty.
- (c), the two lower retries after loop 1 (routines-first-load-unavailable,
  parity-routine-end-both lie-fi; run 50669871894): one cause. Both save a routine straight after
  sign-up (or after adding Sam), while that person's routine list is still on its FIRST load. A
  first load in flight absorbs an invalidation instead of refetching (frontend-core.md, "An
  invalidation during a FIRST load is swallowed"), so the pre-save answer arrives and stands as
  fresh for 60s: no card, the step times out at 30s. Fixed by cancelling before invalidating
  (`useRoutines.js#refreshRoutineLists`), as `refreshHistory` does; safe because routine lists have
  no optimistic writer. A spec that holds the first load past the save comes with the tests.

## Out of scope (flagged, not built)

- Link previews for /r/{code} (loop 3).
- Creator updates screens (loop 3); loop 2 only stores version, source routine/version/steps.

## Seeded for testing

`node scripts/seed-local-account.mjs` (rerunnable; /dev-login signs in with one click):
- nate+seed-huddle@starner.co, the Huddle login: Huddle Quick Start and Huddle 10-Minute Core
  (timed) shown in Explore, Huddle Mobility not. No cover photo yet (waits on Nate's photo), so
  the plain Huddle-colour cover shows.
- Pat (nate+seed-plus): Pat's Push Day shared, Pat's Legs not. The seed prints the link.
- Fran (nate+seed-free): her own Sled Push Intervals, the name of the exercise in Pat's Push Day.
- Riley (nate+seed-pro): Riley's Old Link, shared and then stopped.

## Rounds

- Round 1 (c8acaf0, Dec 20): not passed, nothing critical, every main flow worked. Nate's call:
  only routines you made yourself can be shared (closes "Shared by Fran" re-sharing and a client
  sharing a copy of the trainer's program). Seven medium findings and eight low ones, all taken.
- Round 2 (Dec 20): only-your-own on the server and in the app (Copy to now keeps the original's
  maker and source); Explore below your own list once you have one, shorter cards, the mark on the
  plain cover, no scrollbar and an edge fade, "In your routines"; Copy link always (copyText falls
  back to execCommand over plain http); your own link says "This is your routine" with Open; the
  offline reason under Add; /dev-login reads the return path; Add for someone else opens their copy
  and names them; a Shared tag on cards with a live link; the admin page refreshes Explore on its own
  device; the sign-up page names the routine; the tab title is the routine's name; "Too many opens
  from this network" and a local per-IP limit of 100,000; 10-Minute Core is ten minutes; the admin
  count counts distinct exercises; Help's sort/reorder line. Local test data: Duet's round-1
  "Client Starter (copy)" on Casey was deleted (made before the fix, it still read as Casey's own);
  Fran's round-1 copy of Pat's Push Day was deleted by the API check.
- Round 2 (d945232): every round-1 finding fixed. Nate then simplified sharing (Dec 20): any
  routine on your own list you may change, except a trainer's assigned one; copies may be shared and
  read "Shared by" the sharer. Round 2's Copy to change (keep the original's maker) was reverted; it
  had also made Ben's Copy to of Nate's Family Legs read "Managed by Nate" once made Family. Step
  notes stay in links, with a preview in the share sheet.
- Round 3 (Dec 20): the simpler rule, the share sheet's preview, "In your routines" with Open on a
  shared page you already added, "Add" when the button asks who for. The header's account name at
  320px predates this loop (#708, Dec 13: the name gives way with "…").

## Status

Round 3 up Dec 20; waiting on Duet.
