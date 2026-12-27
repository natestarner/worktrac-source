# What the end-user handbook states as fact: full reference

The complete reasoning behind these rules: what was tried, what broke, who decided and which test pins
it. The short rules that load while editing are in `.claude/rules/`: `user-facing-help.md`. Change a rule there
first, then record the story here.


There is a user-facing help page — the Huddle Handbook — at
`frontend/src/components/help/HelpTab.jsx`, reachable from the account menu. It explains, in
plain English, rules that this codebase implements. **The files this rule loads for are the
ones that can silently make it wrong.**

Stale help is worse than absent help. A missing page costs a confused user; a page that
confidently states last quarter's behavior costs a user who acts on it and then files a bug
that isn't one.

## What the handbook asserts, and what invalidates it

| The handbook tells users… | It goes wrong if you change… |
|---|---|
| est. 1RM is Epley, `weight × (1 + reps ÷ 30)`, a single rep is reported as itself, **and only the first 12 reps of a set count** | `EpleyCalculator.java` (incl. `EST_1RM_REP_CAP`), `utils/formulas.js#epley` |
| PRs rank by est. 1RM (loaded), reps (bodyweight), seconds (holds); **a set with weight on it leads any without, and most reps at bodyweight stays its own record** | `SetMeasures#comparableValue`, `#outranks`, `utils/formulas.js` (same names), `utils/prDetection.js#beatsPrior`, `utils/prSort.js` |
| a workout auto-closes 8 hours after its last set | `WorkoutSessionService.AUTOCLOSE` |
| **a workout's times are fixed from History's Edit**: Date and Start move the whole workout and keep its length; each field saves when you leave it; End changes only the end; an end earlier than the start is the next day, for up to 12 hours; cleared = no length; none while in progress; needs a connection | `WorkoutSessionService#editSession` / `#checkedEnd` (`MAX_EDITED_LENGTH`), `utils/sessionTimes.js`, `components/log/PastSessionTimes.jsx` |
| the rest timer targets 90s and freezes at 10 min | `utils/restTarget.js` |
| a line-chart dot is one session; three metrics are a best set, two are session totals | `components/trends/exerciseMetrics.js`, `weeklyMetrics.js` |
| the calendar on Trends is always 26 weeks and ignores the range toggle, **shades a day by its sets or its minutes of active time, whichever is more**, and that only the last 90 days of it fill in on Free | `components/trends/**` (`consistencyGrid.js#intensityLevel`), `SubscriptionService.FREE_HISTORY_WINDOW` |
| **the number at the top of Trends is the whole period, compared with the same length of time before; a dashed line for that time, but not on All or on Free's 12 weeks**; bars are weeks, or months once All passes 26 weeks | `utils/trendsPeriod.js`, `components/trends/periodWords.js`; pinned by `trendsPeriod.test.js` |
| **Your routines on Trends: the most done first, a mark for each time, "4 of 6 exercises up" from the sets done in that routine only, holds the clock ended left out, and nothing before December 14, 2026** | `utils/routineTrends.js`, `components/trends/routineWords.js`, `chartHelp.js#ROUTINE_LIST_HELP`; pinned by their tests |
| **Worth a look: a lift level for 8 weeks or more, a muscle with nothing for 3 weeks or more** | `utils/worthALook.js#LEVEL`, `#MUSCLE`; pinned by `worthALook.test.js` |
| **Best at each rep count shows from three rep counts up**; what each kind of exercise can plot | `utils/exerciseProgress.js#MIN_REP_BESTS`, `components/trends/exerciseMetrics.js#metricOptions` |
| **the muscle map counts a set once per primary muscle and half per secondary muscle**, leaves conditioning and undescribed exercises off the body, and follows the range buttons (rendered from `MUSCLE_MAP_HELP.lines`, so the "?" and the handbook move together) | `utils/muscleSets.js`, `components/trends/chartHelp.js#MUSCLE_MAP_HELP`, `MuscleMapCard.jsx` |
| what Free and Plus each include, that export is free on both, and that PR detection reads the whole history even when display is clamped | `SubscriptionService` (the `isEntitled` derivation, `BillingPlan.features()` and the window), `billing/**`, `csvimport/ImportController` |
| **that on Pro the trainer's own training is the ONLY person who doesn't take a client place** — an assistant who trains takes one like anybody else | `QuotaService#requirePersonCapacity`'s `clientSeats + 1`, `SubscriptionService#currentClientCount`. ⚠️ Also stated on `marketing/for-trainers.html`, `marketing/pricing.html` and **`marketing/terms.html`**, which is a pricing term — all four move together or the app contradicts the contract |
| **the muscle highlighter (the body drawings) is off by default, account-wide, and only the owner turns it on**; off, the muscles are still named | `V102__add_muscle_map_enabled_to_accounts.sql`'s default, `AccountController#setMuscleMap`'s permission, `hooks/useMuscleMap.js` |
| **routines count as done once a set is logged in one**; the routine's end question shows the whole workout's card (exercises, sets, time), "Nth time" and new bests, and nothing follows a choice; End workout during a routine asks the routine's question; the routine's own page (how often, each exercise in it, each time with its length, who else has it); History names the routine with its length; editing a routine keeps its history | `RoutineRunService` (`findDoneRuns`, `tallyByRoutine`, `report`), `RoutineService#keepSteps`, `EndWorkoutSheet.jsx` (`RoutineRecords`, `routineSheetTiles`, `handleEnd`), `SessionBar.jsx` + `hooks/useRoutineQuestion.js`, `TrendsRoutinePage.jsx`, `utils/routineTrends.js`, `utils/routineRuns.js` |
| **targets in a self-paced routine**: optional, and without them Log fills in from last time; sets plus a weight, reps or both (a hold: sets only), the same or different each set; each set starts at its target, blanks and extra sets from last time; Target is the first card; ×3, 1/3, then the check; Next always works; each person's own | `timedSteps.js#stepTarget`, `formulas.js#prefillWithTarget`, `routineProgress.js`, `RoutineBuilder.jsx`, `ExerciseDetail.jsx#TargetPage` (`parity-self-paced-targets.spec.ts`) |
| **alternatives in a routine**: added under a step in the builder with a note each; everyone chooses their own on the routine's page and keeps it until they change it; own weight and reps per exercise, sets and reps carry over at first but never a weight; Swap during a self-paced routine is today only unless Keep for next time; in the timed player Swap covers the rounds still to come, a family taps a name; the review can change it and keep it; a shared link shows alternatives, never who does which | `RoutineChoices`, `RoutineTargets`, `stepAlternatives.js`, `StepAlternatives.jsx`, `RoutinePage.jsx`, `LogSwapSheet.jsx`, `PersonSheet.jsx`, `TimedReview.jsx#ReviewSwap` (`parity-step-alternatives.spec.ts`, `family-step-alternatives.spec.ts`) |
| **family routines (shown to everyone since 2.0)**: the Family switch with two or more people, the Family tag and that each person places it in their own list (Reorder routines moves it for nobody else), who changes the steps (creator, account holder, trusted), everyone else can start it but not change it, what each person logs is their own, a copy is your own, not offered where people can't see each other; **starting asks "Who's doing this?" (everyone you can log for, last time's group ticked), each person ticked gets their own card and step, ends it on their own, counts it as their own time done, and Who has it says when each last did it**. Nothing about targets: they show only on timed routines (Phase 3), so the handbook adds them then | `RoutineService` (`mayChange`, `requireFamilyAllowed`, `copy`), `RoutineListOrder`, `RoutineExerciseDto.from`, `RoutinesTab.jsx`, `RoutineBuilder.jsx`, `useRoutineStart.jsx` + `WhoIsDoingThisSheet.jsx`, `RoutineRunService` (`tallies`' `lastTogether`, `who`) |
| **timed routines (shown to everyone since 2.0)**: the Timed switch, Countdown vs Until done, the defaults (cardio 5:00, other timed 0:30, reps Until done), no rest after the last step of a section, Duplicate, Remove in the step with Undo, **warm-up and cool-down (play once), Rounds (up to 10) and the rest between rounds (a time or Until ready), and that an untimed step counts each time it plays in the total**, everyone's own targets, **and a different weight and reps each round** (two or more rounds, round 1's when turned off); **the player**: a 10-second count-in, beeps for the last three seconds and a halfway cue, Back/Pause/Skip/+30s and the hold-to-unlock lock, a phone call pauses it, one clock for a family with each target under its name and a sheet for each person (tap a name; Drop out, Add someone, tap to rejoin), the playing bar (tap, swipe up, pause), the rest timer stays out of the way, it keeps time when closed or locked (step alerts in the App Store app), ends itself after an hour waiting, logs nothing while playing, Skip on a Countdown skips it and its rest (on Until done it moves on like Done), and a step left in its first 5 seconds counts as skipped | `utils/timedSteps.js` (`stepDefaults`, `restAfter`, `routineTotal`, `roundTargets`), `RoundLines.jsx`, `RoutineExercisePicker.jsx`, `utils/timedPlay.js` (`GET_READY_SECONDS`, `SKIP_FLOOR_MS`, `IDLE_END_MS`, `catchUp`), `context/TimedPlayContext.jsx` (cues, alerts, the phone-call pause), `components/timed/**`, `SessionBar.jsx`, `ExerciseDetail.jsx`'s rest-timer gate |
| **the Lock Screen card (in the iPhone and iPad app only)**: the step on the clock or the rest timer (iOS 16.2), each step in turn while locked, its notification replacing the last (iOS 26 with Apple Health allowed), asked once, reads and saves nothing, a no changes nothing else, where to change the answer | `liveActivityContent.js`, `LockedRoutine.jsx`, `lib/native/liveActivity.js`, `lib/native/workoutSession.js`, `LiveActivityPlugin.swift`, `WorkoutSessionPlugin.swift` |
| **saving workouts to Apple Health (described in the iPhone and iPad app only; offered on an iPhone)**: App settings → Apple Health, off by default, one person per iPhone, workouts finished from then on, saved while Huddle is open, never twice with a Watch, a changed time follows, a delete doesn't, past days aren't saved, reads nothing | `lib/healthSaving.js`, `HealthSync.jsx`, `HealthSection.jsx`, `lib/native/health.js`, `HealthSavePlugin.swift`, `WatchQueue.swift#onWatch` |
| **the Apple Watch (described in the iPhone and iPad app only)**: log a set, Next and Skip, Finish on the workout's list, the exercise's name for its drawing, notes and today's sets, correct, delete, swap for today, log for someone else, timed routines, following one with other people, late taps without Apple Health | `ios/App/HuddleWatch/` (`Screens`, `LogScreen`, `WorkoutScreens`, `TimedScreens`), `utils/watchPlan.js` |
| **following a family routine on your own phone**: each ticked person with a login is invited at Start (a notification on their phone if they use the App Store app and allowed notifications, else an email); Join on the routine in Routines, or at the top of the Log page, while it runs; the starter controls it, other phones have only Leave (to your own review); **Back to the routine** on that review (or the invitation again) rejoins until you save, missed steps skipped; each person saves their own; the starter's phone shows "Invited, not here yet" / "On Sam's phone · Step 3 of 5" / "Left · Step 4 of 5" / "Not connected", and "On their own" then "Finished on their own" after Continue on your own; it needs a connection, a phone that loses it keeps time, says it can't reach the starter's phone and catches up, and "Continue on your own" after the starter's phone is quiet for a minute | `routinegroup/**` (`RoutineGroupService`, `RoutineInviteDelivery`, `RoutineGroupMember#checkIn`'s `finishedAt`), `push/**`, `lib/native/push.js`, `utils/groupRun.js` (`NOT_CONNECTED_MS`, `STARTER_SILENT_MS`, `rejoinGroup`, `followerLines`, `starterQuietText`), `context/TimedPlayContext.jsx`, `components/timed/FollowPage.jsx`, `FollowAlong.jsx`, `TimedReview.jsx`'s Back to the routine, `RoutinesTab.jsx`'s Join, the Log page's Join (`routines/JoinRow.jsx`, `ExercisePicker.jsx`) |
| **a copy's original changed**: the line on the card and page, that nothing changes until you choose, that updating keeps weights and reps on the exercises that stay and the name you gave the copy, and that Keep mine hides it until the next change | `RoutineUpdateService`, `RoutineChanges`, `RoutineUpdate.jsx`; pinned by `RoutineUpdateTest`, `RoutineUpdate.test.jsx`, `parity-routine-update.spec.ts` |
| **on Free a routine's page covers the last 90 days, while times done counts every time** (and the "Free and Plus" note names the page) | `SubscriptionService.FREE_HISTORY_WINDOW`, `TrendsRoutinePage.jsx` |
| exactly which actions work offline vs. need a connection — **including that History, PRs and Trends all read offline**, and that a how-to video needs a connection while the muscles beside it do not | `useRequireOnline.js`, `useGatedMutation.js`, or moving a write between the two; `hooks/useStatsFromHistory.js` (PRs and Trends read from the device's History); `components/exercise/ExerciseVideoCard.jsx` |
| import requires `Exercise` + `Date` + (`Reps` or `Duration (sec)`), and every other column's default; **the last four columns carry a timed routine's set facts and import brings them back** | `csvimport/**`, `export/**` |
| adding an exercise you already have opens it instead of duplicating | `utils/exerciseDuplicates.js` |
| **before you star or log anything, the Log page offers a few common exercises ("Start with one of these"), each pictured; opening one adds nothing, logging a set puts it on your list; the ones you don't have stay below your own ("Try one of these") until you have five** | `components/log/starterExercises.js`, `ExercisePicker.jsx` |
| **the first time you do an exercise**: Weight & reps starts empty with "Enter a weight" and "Enter 0 for bodyweight" under it; Bodyweight and Time start at 0 under "Added"; Add exercise offers Weight & reps / Bodyweight / Time; Customize switches the first two for your own exercises | `utils/exerciseLoad.js`, `ExerciseDetail.jsx`'s `needsWeight`, `AddEditExerciseModal.jsx`, `ConfigureExerciseModal.jsx`, `V108__seed_library_load_types.sql` |
| **search finds other names ("OHP", "RDL") and muscles**, after name matches, and says why under the result; **plurals, hyphens and "db"/"kb" are understood** | `utils/exerciseSearch.js` (`rankExercise`, `matchReason`), `V96__seed_library_exercise_aliases.sql` (the examples must stay seeded) |
| **search: Cancel starts the next search fresh; in a browser, Back from an exercise opened from the results brings them back as they were** | `components/log/LogTab.jsx` (`cancelSearch`, `leaveSearchForExercise`, `reopenSearch`), `ExerciseSearchScreen.jsx` (`initialTerm`, `initialScrollY`), `components/log/searchRoute.js#keptSearchState` |
| **which records are celebrated** (est. 1RM, top weight, session volume), that volume fires once per workout, that a first-ever set is a starting mark with a quieter "First <exercise>" card — **only the very first set; anything beating it, same workout included, is a full "New PR!"** — **and that offline (server unconfirmed) a first set gets the full "New PR!" instead**, that the celebration stays until dismissed, what it says you beat, and when it offers "Your climb" (three workouts that raised the best; 90 days on Free) | `exerciseMetrics.js`'s `pr` blocks, `utils/prDetection.js` (`isCertainFirstEver`, `summaryConfirmsNeverLogged`), `UIContext#showCelebration`, `PRCelebration.jsx`, `NewPrCard.jsx`, `prCard.js` |
| **what volume counts** — weight × reps, total reps on a bodyweight exercise, total time on a hold — and that an exercise's first workout sets the volume baseline rather than a record | `utils/sessionVolume.js`, `stats/SessionVolume.java`, `shared/record-rules/session-volume-cases.json` |
| **runs, rides and rowing**: which exercises take a distance, that it is optional, where miles / kilometers and the vest are, how each pace reads, and that pace counts from 1 mi, 1 km or 500 m | `utils/distance.js`, `utils/formulas.js#speedMeasure`, `V177` (the ten exercises) |
| **that PR detection happens on the device, so it works with no signal** | moving detection back to the server's `isPR`, or gating it on `useOnlineStatus` |
| History badges name WHICH record fell, and a session total badges the entry rather than a set | `utils/historyPrFlags.js`, `components/shared/PrBadge.jsx`, `SetPillRow.jsx` |
| **on the PRs board, Top weight skips a bodyweight exercise and an unweighted hold, Best set skips those and every Time exercise, and Reps skips a Time exercise** — the row then shows that exercise's best effort in grey. Est. 1RM and Volume apply to every exercise (a hold's Est. 1RM row is its longest time; its Volume is its total time) | `utils/statsFromHistory.js` (`prBoard`), `prs/prMeasures.js`, `trends/exerciseMetrics.js` (`recordMeaning`), `trends/chartHelp.js` (`prRecordHelp`), `HelpTab.jsx` (PRs) |
| **every record is marked the same way everywhere** — same glyph, same single colour, same rule — on History, on the Log screen's set rows and in "This workout". **A hold's record is a clock** (it is the Est. 1RM record for a hold, so the PRs board keeps it under Est. 1RM, captioned Longest time); the trophy is an estimated 1RM, or most reps on a bodyweight exercise. History's key names every shape | `utils/historyPrFlags.js`, `PrBadge.jsx` (`recordGlyph`, `recordLegendEntries`), `index.css`'s `--color-record-*`, `HelpTab.jsx` (History), `historyHelp.js` |
| **a record marks the set that BEAT your previous best**, so repeating your best does not mark it again; **an equal est. 1RM at a heavier weight is a new record** (Nate, Dec 20, 2026) | `historyPrFlags.js`, `prDetection.js#beatsPrior`, `formulas.js#isBetterRecord` (the retired `formulas.js#isPrSet` tie rule — see `log-screen.md`) |
| **when two sets tie, the heavier one holds the record; an exact repeat leaves it with the earlier workout** (and a vest only decides which of two equal holds is named) | `StatsService#bestSet` / `isBetter` and the chronological set loads, `utils/statsFromHistory.js` |
| History's date search: **a workout that ran past midnight counts on both days, and its heading shows both dates** | `utils/exerciseFilter.js#sessionDaySpan`, `HistoryTab.jsx#sessionHeaderLabel` |
| **reloading on History, or pulling down on it in the Home Screen app, re-downloads the whole History of the person on screen**, and offline it waits for the connection | `lib/historyReload.js`, `components/history/PullToRefresh.jsx`, `refreshHistory`'s `full` in `lib/queryClient.js` |
| **in the App Store app only**: the phone says when the rest bar fills even when locked or in another app, and the screen stays on mid-workout | `hooks/useRestNotifications.js`, `lib/native/notifications.js`, `lib/native/keepAwake.js`, `SessionBar.jsx`'s keep-awake effect. App-only copy, pinned in `HelpTab.native.test.jsx` |
| **on the web**: an iPhone or iPad can get Huddle from the App Store (linked), and any other device uses Add to Home Screen. The link is `/me`'s `client.appStoreUrl`, so with `NATIVE_APP_STORE_URL` unset the page offers only Add to Home Screen | `NativeAppProperties`, `ClientConfigDto`, the `NATIVE_APP_STORE_URL` env var. Pinned in `HelpTab.native.test.jsx` and `help.spec.ts` |
| **where Sign in with Apple / Google is offered** (and ONLY there, from config.json's `socialSignIn`): Continue with Apple/Google creates a household with no password or code; an existing email must sign in with its password and connect from Profile (never auto-linked); deleting confirms with the provider (with Apple whenever Apple is connected, since it disconnects the Apple ID); Profile → Sign in with connects/disconnects, and disconnecting signs out every other device; Set a password; **use the same way in each time; the button this device used last says "You last signed in with …" underneath, and a sign-in that would create a new household first asks "Already have a household?"** | `SocialSignInService` (the existing-email refusal), `AccountDeletionService` / `ReconfirmationService` (what deletion asks for), `SocialSignInService.disconnect` (`token_version`), `lib/native/socialSignIn.js#availableSignInProviders` (where it is shown), `lib/lastSignInMethod.js` + `ProviderButtons.jsx` (the caption) + `SocialSignIn.jsx`'s `ExistingHouseholdHint` (the name step's question). Pinned in `HelpTab.signIn.test.jsx` |
| **asking Claude, ChatGPT or Grok (`#ai`)**: which apps, and where each adds Huddle (Settings' set-up steps say the same); Plus only; only "you" is ticked to start; whoever connects confirms they are 18 or older; you can share the people you log for (account holder anyone, trusted anyone but the account holder, everyone else only themselves; Pro only yourself); anyone included sees it in App Settings; Disconnect ends it at once; a password change ends your connections; leaving Plus pauses them | `aiconnect/AiSharing`, `AiOAuthService`, `AiToolGuard`, `AiCallerFilter`, `BillingPlan.proFeatures`, `routes/ConnectPage.jsx`, `settings/AiConnectionsSection.jsx`. ⚠️ The handbook is ALSO what `get_help` serves the AI (`helpExport.test.jsx` regenerates `help/huddle-help.json`), so a wrong line here is told to people twice |
| **that deleting a household emails everyone with a login to it** | `account/AccountDeletedEvent.java`, `AccountDeletionService` (who is emailed). Pinned in `HelpTab.signIn.test.jsx` |
| **that Huddle emails you whenever an AI app is connected to your login, and that a password reset ends every AI connection made from it** | `aiconnect/AiAppConnectedEvent.java` + `AiOAuthService.approve` (who is emailed, and when), `EmailService.sendAiAppConnected`, the token-version check in `AiCallerFilter` (what a reset ends). Pinned in `AiConnectFlowTest` |
| **changing your email**: Profile → Change, a code to the new address and nothing changes until it is entered, other devices and AI apps sign in again, the old address gets a "This wasn't me" button that works for 7 days and what it does (address back, new password, Apple / Google added since removed, every device signed out), everyone changes only their own; it needs a connection | `EmailChangeService` (what confirm and `secure` do, `SECURE_LINK_LIFETIME`), `EmailService.sendEmailChangedNotice`, `ChangeEmailModal.jsx`, `SecureAccountPage.jsx` |
| **that Huddle emails you when your password or sign-in changes, and what to do if it wasn't you** (Forgot password; disconnect a connected Apple / Google first) | `user/SecurityNoticeEvent.java` (which changes are announced), `EmailService.sendSecurityNotice` (the remedies). Pinned in `HelpTab.signIn.test.jsx` |
| **that an assisted machine ranks by its help, less being better**: which two machines, that more reps breaks a tie, that no help beats any, that help adds nothing to pounds and has no volume or top weight record | `SetMeasures.java` / `formulas.js#comparableValue`, `sessionVolume.js#canTakeVolumeRecord`, V189 (which machines). Pinned in `set-measures-cases.json` and `parity-assisted-machine.spec.ts` |

**If your change alters a row's left-hand column, update the handbook in the same PR.** If it
doesn't, no action — this rule is not a prompt to re-read the page on every edit.

## Derive it, don't restate it

The handbook's Trends section renders its per-metric copy from `EXERCISE_METRICS[…].dotMeaning`
and `WEEKLY_METRICS[…].barMeaning` — the same constants `ChartHelp` reads, so the in-app `?` and
the handbook can never disagree. `chartHelp.test.js` already asserts every metric carries one.

**Do not replace those reads with pasted prose**, and when adding a metric, the new
`dotMeaning`/`barMeaning` is what reaches both surfaces. This is the same "one derivation, two
consumers" rule `docs/architecture/import-export.md` applies to the CSV round trip.

Prose that genuinely cannot be derived (the Epley formula, the 8-hour rule, the offline split)
is what the table above exists to catch.

## Section anchors are API

Every section is addressable as `/app/help#<section>`, and the page's own contents list depends on
those ids. They are the intended target for contextual deep-links from elsewhere in the app — the
chart `?` panels being the obvious next one. **Renaming an id breaks every link into it**, so grep
before changing one. `HelpTab.test.jsx` pins the list deliberately as a literal rather than
deriving it from the component, since a derived list would agree with any rename.

Current ids: `setup`, `people`, `logging`, `rest`, `time`, `own`, `routines`, `history`, `prs`,
`trends`, `personal`, `settings`, `plan`, `data`, `ai`, `offline`, `trouble`. (`ai` is also the
`resource_documentation` link the connector's discovery metadata publishes.)

(`plan` was missing from this list while `HistoryWindowModal` linked to it — the one id a
contextual deep-link actually used.)

**A deep link has to SCROLL, and nothing does that for free.** `HelpTab` carries an effect that
scrolls to `location.hash` on mount, because neither entry path manages it alone: a full load looks
for the element before React has rendered it and never retries, and a client-side `<Link>` changes
the URL without scrolling at all. Both presented identically — the handbook opening at the top of a
very long page, with the named section twelve thousand pixels below the fold — so it read as a dead
link rather than a scroll bug.

The in-page `<a href="#id">` links are a *different* mechanism (the browser's own fragment
navigation) and were never broken. Don't "unify" them onto the effect: a hash-only anchor click
fires `hashchange`, not `popstate`, so `useLocation` may not even re-run for it.

Guarded by `help.spec.ts`'s deep-link spec and `free-window-notice.spec.ts`'s
"How Free and Plus differ" spec — both assert the heading clears the sticky chrome **and** that
`scrollY` actually moved. Visibility alone proves nothing here: the whole handbook is in the DOM, so
a heading far below the fold is "visible" to a query and useless to a reader.

## The page must survive the basement

It is a route inside the app, not a link to `huddle.fitness`, specifically so it works with no
signal — `vite.config.js`'s `globPatterns` precaches every built chunk and `navigateFallback`
resolves `/app/help` offline. `offline-durability.spec.ts` cold-boots it with the network off,
which is the assertion that keeps this true.

**Do not move this content to the marketing site** (separate origin, no service worker — a dead
tap in a basement), and do not give it a runtime dependency (a fetch, a CDN asset, an image URL)
that fails offline.

It is also **eagerly imported**, like every other route in `App.jsx`. `React.lazy` would save
~6KB gzipped and cost the app its only Suspense boundary plus a second route-loading mechanism —
against `resilience.md`'s "reuse the mechanism" table. A route that must fetch a chunk is a worse
failure shape than one that cannot, even when the chunk is precached.
