# Loop 6: before the release

Branch: `worktree-feat-loop6-before-release` · PR: https://github.com/natestarner/worktrac-source/pull/734 (draft) · Worktree: `.claude/worktrees/feat-loop6-before-release`
Brief allows /deploy-to-lower after a clean round: no (stop at green CI and ask Nate)
Migration approved by Nate: yes, V158 only (plan, Dec 22: "Yes, add all of it"). A nullable `people.color` plus the backfill; anything more needs a new yes.

## Plan (as received)
- Plan: https://claude.ai/artifact/QWaDEX7UptJhSxqheXsaQE
- Person colors spec: https://claude.ai/artifact/EBY9Mq9CFrWwV4FziiGPvy (an HTML artifact, not a doc)
- Regression report: https://claude.ai/artifact/48gzZ35dLozT4tvYtQCk7b

Limits: no change to sync, retry or live-run timing; never touch production; compile checks only during
rounds; don't merge until Nate has approved the item 4 wording; stop after three failed rounds.

## Findings, sorted (Dec 22, before building)

Measured on this worktree's stack, or on a production build for M1, unless it says "read".

**Real, to build**
- **M1.** Reload worked on a page the service worker controls. It did nothing on a page no worker
  controls (first visit, hard refresh): `controllerchange` never fires there, and that event is the only
  thing that reloads. It also did nothing while the old worker had a download that never finished.
  Chromium and WebKit agree. Fix: a tap on Reload reloads the page itself if nothing has happened after
  3 seconds. Only the tap, never `tryForceUpdate`. One plain reload was enough for the uncontrolled
  pages; with the stuck download three were not, so that case is not promised. Not doing: unregistering
  the worker, which could leave someone offline with no app.
- **M2.** With a note and a target on the step, controls end below the screen at 320x568 (after Back),
  375x667 and 493x742; 390x844 was fine. `useHeroRoom` (TimedPlayer.jsx) only remeasures when the
  picture's box resizes, and a box squeezed to 0 stops resizing.
- **M3.** Number is 20px at 1178 and 1702. Off-center is the one-stepper (bodyweight) case (read).
- **W1, W2, W3, W5, W6, W7** as the plan words them. W6 is the weekly chart only: "Today" and
  "Yesterday" are right on a chart of days.
- **W4**, with a condition: "No X logged yet." only when all of the person's history is on screen. On
  Free, older workouts are hidden (`useHistoryWindow`), so it could be false there.
- **F1.** `sortPrRows` already ranks by kind for session volume; the Est. 1RM entry carries no kind.
- **F2** (read), **F3** (from the second Edit on; the first one opened at the top), **F4**, **F10** (read).
- **F8** (read): deleting leaves `lastLogPath` on the deleted exercise. Clear it on delete only.
- **F12** (read): the whole "Sign in with" section renders nothing until its data loads. Hold its space.
- **F14**, only "lb" touching the edge. **F17** (274px of 390) and **F18**: no past decision found; one CSS rule each.

**By design, don't raise again**
- **F5** the builder caps notes at 200 with a counter.
- **F6** `.player-note-pill` comment: a wrapped note pushed the clock down; the whole note is in the
  routine's plan and the review.
- **F7** PlayingBar.jsx header: "its name and note".
- **F9** Help: members can add an exercise to the shared list.
- **F11** loop 5, round 2.
- **F13** index.css keeps the scroll bar's space from 600px up only, on purpose. Nothing moved at 620
  and 1178; at 599 the page moved 15px. Duet's window was 493.
- **F14** the filled box: `.stepper-value--needed`, and Help describes it.
- **F15** opening matching sections is loop 5 N18. Highlighting the word is new work, not built.
- **F16** formatSet.js.
- **F19** Select.jsx and loop 5 N17: native lists, for the iPhone wheel. Trends' picker is native too.
- "Trusted" on Plus and "Assistant" on Pro: accountVocab.js (settled in the plan).

## Decisions and pushback
- Dec 22: critique sent. Nate: "Yes to both, send it", to the app-link split and the policy wording
  corrections. Duet agreed with every "by design" above.
- **App links.** The App Store app no longer claims `/r/*`; Huddle Lower still does. Later one-line
  change, NOT in this loop: once the iPhone version with the shared routine page is live, add
  `{ "/": "/r/*" }` to the App Store app's list in `apple-app-site-association.json` and to
  `appLinks.test.js`.
- **The Dec 14 decision on the player** is in `frontend/src/index.css`: the `.player` min-height comment
  ("A MINIMUM, not a height") and the `.player-lanes` comment ("never scrolls inside itself"). So a step
  that can't fit makes the page scroll, and the Next bar and controls (`.player-dock`) now stay on screen
  while it does. Loop 4's rule stands: 320x568 with three people and no note doesn't scroll.
- **Reload (M1)** loses nothing: it is the same page load the update already did. Checked with a set whose
  request was cut off (kept over the reload, sent itself after) and a running timed routine (carried on).
- **Tabs already open on prod at this release** run the old Reload: it works for most; on a first visit
  left open it does nothing, and a plain refresh fixes that.
- Colors: `PUT /api/people/{id}/color`, same check as the name (`requireWritablePerson`).

## Out of scope (flagged, not built)
- "Nate is doing this now" staying on Ben's card after a discarded run (live-run timing).
- The AI connect page (`ConnectPage.jsx`, `.ai-person__avatar`) still draws a gray initial. Nate: "Leave
  it for now". Revisit once Claude and ChatGPT have approved the connector.
- Seen by Duet, not from this loop: after Save all on a family routine, reloading while "End workout?" is
  up brings back the old routine card on Log; in a ten-person household the selected pill can be off
  screen after a refresh; in dark, the hidden skip link's shadow is a faint smudge at the top left.

## Seeded for testing (rerunnable, `seedPersonColors`)
- `nate+seed-big@starner.co`: ten people. Theo has no saved color, Iris shares Max's, and Max trained last
  week but not this week.
- The same household: "Full House Circuit" (family, timed: a long-named timed step, a Done step with
  targets and a rest, a step with a note), with targets for six people. Max has a login,
  `nate+seed-bigmember@starner.co`.
- `nate@starner.co`: "Note and Target Circuit" (family, timed, a note and a target on one step).

## Rounds

### Round 1 (built Dec 22)
Everything in the plan: person colors with V158, the Records line, M1 to M3, W1 to W7, F1, F2, F3, F4, F8,
F10, F12, F14 (the "lb"), F17, F18, the three policy pages and the app-link split.
M2: the picture now also gives back whatever the page has grown past one screen.
Checked on this stack: the player at five sizes, colors at 320, 390 and 820, light and dark, offline, and
who may set whose. Frontend unit tests 4592 pass, backend unit tests 589. e2e not run yet.

**Passed Duet's test, Dec 22, with seven small fixes.** Nate, to Duet's trimmed player layout, the three
privacy lines and the other small fixes: "Send the trimmed one".

### After round 1 (the seven fixes and the tests, Dec 22)
1. **Player tiles.** From three people, two per row at every size (Nate's idea), under `.player--crowd`
   only; `player--many`, `player-lanes--grid` and the short-screen tile rules are gone. The check's ring is
   the person's color and the circle goes on steps with a check. In dark, 10 of the 18 colors were under
   3:1 as a ring (indigo 2.2), so there the ring is mixed with 20% white: 3.5 or more on all; light is 4.0
   or more. Targets are written tight there ("187.5lb×10"): spaced, one ran under its check at 320.
2. **Nothing logged:** no check, no ticks.
3. **privacy.html:** the three lines, word for word as Duet sent them.
4. **Record badges sheet:** icon level with the name, the name semibold.
5. **Reload** reads "Reloading…" and is off until the page goes; Later is unchanged.
6. **Help, People:** someone with their own sign-in changes theirs in Profile, under You.
7. **Offline:** "Changing a color needs a connection." takes the place of the line under the color's name.
   It doesn't cover the Name block.

### After Duet's retest (passed at f977075, Dec 22)
Nate, to Duet's two last player changes: "Send both and tell Claude Code to pull down from main again".
- **The sentence "You're running this for ..." is gone** (he had asked what it meant), and each person's
  status row is under the names, in the markup too, at every size.
- **Two per row from two people**, not three. One person doesn't change.

**Page scroll in px, with someone in the run who has their own login** (Done step / note step / Rest / long
timed step):

| Screen | 2, 3 or 4 people | 5 or 6 people |
|---|---|---|
| 320x568 | 0 / 0 / 0 / 0 | 9 / 21 / 28 / 9 |
| 375x553 | 0 / 0 / 0 / 0 | 24 / 35 / **42** / 24 |
| 375x667 | 0 / 0 / 0 / 0 | 12 / 27 / 45 / 18 |
| 390x844 | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |

Bold: the last row is 8px behind the Next bar at rest, the only case left. Pause is always on screen.

**Code review** (`/code-review high`), five findings, all real, all fixed with a test:
1. A tab opened at its top (F3), but Back then opened the last tab at its top too: the scroll ran before the
   browser had saved the page being left. Now after the route changes. Reproduced in Chromium and WebKit.
2. On Free, "No X logged yet" (W4) could show before the server had said whether older workouts are hidden.
3. It could also show about sets still waiting to sync (`useSessionEntries` now answers that).
4. A color that saved went back to the old one when the read after it failed.
5. Later stayed on after Reload, and the page reloaded anyway. Later is off once Reload is tapped.

**Security review:** nothing found. **Resilience review:** findings 2 to 5 above are its cases too; no new
connectivity branch.

**Dev server** (Nate: group it in this PR): Vite's 0xC000013A exits came from the visible terminal window
Windows opened for it; closing that, or a Ctrl+C in it, killed it. `supervise-server.js` now hides it.

**Tests.** Frontend unit 4643 pass. Whole e2e suite in Chrome on the merged code: 715 passed, 1 skipped.

## Status
Waiting on green CI and Nate's yes to merge.
