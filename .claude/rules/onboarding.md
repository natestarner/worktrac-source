---
paths:
  - "frontend/src/components/onboarding/**"
  - "frontend/src/lib/onboardingPending.js"
  - "frontend/src/lib/focusTrap.js"
  - "frontend/src/components/shared/Modal.jsx"
---

# First-run guided tour

Eight-step driven-spotlight tour (`components/onboarding/`) + a welcome modal shown once on a
brand-new registration. Full design narrative lives in the plan this shipped from; the invariants
below are what a future change must not break. Each file's own header comment carries the
reasoning — read those before changing the mechanism, not just this list.

## The contract a future change must not break

- **`data-tour-anchor` values are shared, not duplicated.** Every component carrying one imports
  its value from `TOUR_ANCHORS` (`tourSteps.js`) rather than typing the string. A typo in either
  place is a *silent* no-spotlight with no error — `tourSteps.test.js` catches a stale `TOUR_STEPS`
  entry, and each carrying component's own test asserts its attribute is still present, but nothing
  catches a typo made in both places at once. Removing an attribute from one of the six carrying
  components (`TabsNav`, `PersonPillBar`, `ExercisePicker` x2, `ExerciseDetail` x2, `RoutinesTab`,
  `UserMenu`) silently degrades that step to the missing-anchor centred fallback — not a crash, so
  it won't page anyone.
- **`Modal.jsx` and `ProductTour.jsx` share `lib/focusTrap.js` and one scroll lock.** The lock
  is a CSS rule, `body:has([data-scroll-lock])` in `index.css`: each overlay marks its outermost
  element `data-scroll-lock`, and the page stays still exactly as long as one is in the page.
  A third overlay that needs either reuses them. Don't bring back a JavaScript lock that saves the
  body's overflow and restores it on close: two stacked dialogs closing in the other order (a
  person's sheet, then "Remove Sam?" on top) restored "locked" and froze the page until the app was
  killed (TestFlight, 2026-11-30). `dialog-scroll-lock.spec.ts` pins it.
- **The welcome (`WelcomeModal.jsx`, "Day 1") is not a `Modal`** but keeps its promises: locked page, focus trap, "Let's go" is the big
  button and lands on Log, "Show me around" is the tour, Escape is "Let's go", no close on a tap beside it. Its dialog stays named "Welcome to Huddle". How it moves: `motion.md`.
- **Runtime state (`tour: { stepIndex } | null`) lives in `UIContext`, never `AppStateContext`.**
  Onboarding belongs to the account, not to whichever person is active — `AppStateContext.byPerson`
  would fork it on a person switch and (via `PERSON_DEFAULTS`) turn it into a persisted-schema
  change for state that must never persist across a reload.
- **The `setDraft` and the path restore in `ProductTour`'s exit handler (`finishOrSkip`) happen
  in the same handler, every time.** The open exercise is a route (`/app/log/exercise/<id>`), so
  restoring the snapshot's path is what reopens it, and the navigation renders after the draft is
  in context. Splitting them across handlers reopens exactly the prefill-stomping bug in
  `docs/incidents/2026-08-12-prefill-overwrites-typed-weight.md`. (There is
  no search to restore: the Log search's text lives only on its own screen since 2026-11-27.)
  `ProductTour.test.jsx`'s restore tests pin all six draft fields, the exercise, and the pathname
  together for this reason.
- **Step 5 puts a sample weight in (`screen.sampleDraft`, `TOUR_SAMPLE_DRAFT`)**, written by
  the arrange effect in the same batch as the exercise select, as a `'user'` draft so the prefill
  leaves it alone. Without it a brand-new person's tour exercise has a blank weight over a
  disabled "Enter a weight" (TestFlight 1.4). It needs no restore of its own:
  `finishOrSkip` already puts back all six draft fields from the snapshot, and it must stay the
  LAST draft write. Nothing is logged; the overlay blocks the button, which
  `onboarding-tour.spec.ts`'s click-through test now proves against an enabled one.
- **The welcome flag (`lib/onboardingPending.js`) is armed only in `AuthContext.confirmEmail`,
  never `login`.** `confirmEmail` is the only path where the account is provably created in the
  same request; `login` runs on every ordinary sign-in an account will ever do.
- **`e2e/tests/support/auth.ts`'s `registerHousehold` dismisses the welcome modal
  unconditionally** (a `.click()`, not an `isVisible()` check) whenever it signs up through the
  screens. (Most specs sign up over the API, which never arms the welcome.) Don't make that conditional — see the function's own comment for the
  actionability-wait race a conditional check would reintroduce.
- **The tour's navigations replace, never push** (arranging a step and putting things back): it runs in the place of
  the page it was started from, so Back from Help afterwards is the screen before Help. `onboarding-tour.spec.ts` pins it.
- **The tour's own screen-arrangement is declarative** (`TOUR_STEPS[i].screen`), applied by one
  effect keyed on the step. Don't add an imperative branch for a new step — declarative is what
  makes stepping backward re-arrange for free.
- **A screen that hides a step's anchor behind a choice must show it during that step.** The routines step is about
  Explore, so `RoutinesTab` shows Explore while the tour is on it (it reads `tour.stepIndex` from `UIContext`; nothing
  is held after). It points at the first row of cards; at the Routines | Programs | Explore switch where the screen is too short
  for both the cards and the tour's card; at New routine with nothing on Explore. A missing anchor is a silent centred
  fallback, which is how a wrong view once shipped unnoticed until `onboarding-tour.spec.ts`'s full walk.
- **No step for what is obvious** (Nate, 2026-12-30: Log set shares the numbers' step, lit together; the smallest phones light the numbers only). Making a routine with an AI gets its words in the
  routines step when people can do it, not before.
- **The spotlight remeasures on the BODY's and the content column's (`#main-content`) size.** The
  body is held at least a screen tall, so content above an anchor going away moves the anchor
  without resizing the body: a brand-new exercise draws no summary cards (P2) and the spotlight
  stayed 69px below Weight and reps. A new layout shift that moves an anchor without resizing
  either needs its own trigger.
- No branch in this feature reads `useOnlineStatus` or awaits a fetch to decide whether to
  render a step. `parity-onboarding-tour.spec.ts` exists specifically to catch that regression —
  see `.claude/rules/resilience.md`'s mechanism table before adding one.
