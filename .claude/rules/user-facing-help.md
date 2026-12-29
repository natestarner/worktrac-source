---
paths:
  - "backend/src/main/java/com/worktrac/backend/stats/**"
  - "backend/src/main/java/com/worktrac/backend/workoutsession/**"
  - "backend/src/main/java/com/worktrac/backend/csvimport/**"
  - "backend/src/main/java/com/worktrac/backend/export/**"
  - "frontend/src/components/trends/**"
  - "frontend/src/components/help/**"
  - "frontend/src/components/family/**"
  - "frontend/src/utils/familyPage.js"
  # Routine runs: what the handbook says about times done, a routine's page and the Free window.
  - "backend/src/main/java/com/worktrac/backend/routine/RoutineRunService.java"
  # What the handbook says about updates to a copy.
  - "backend/src/main/java/com/worktrac/backend/routine/RoutineUpdateService.java"
  - "frontend/src/components/routines/RoutineUpdate.jsx"
  # A how-to video on your own exercise: who may add one, and what travels when it is shared.
  - "backend/src/main/java/com/worktrac/backend/exercise/OwnExerciseVideos.java"
  - "backend/src/main/java/com/worktrac/backend/exercise/ExerciseComparison.java"
  - "frontend/src/utils/timedSteps.js"
  - "frontend/src/utils/timedPlay.js"
  - "frontend/src/components/timed/**"
  - "frontend/src/components/programs/**"
  - "frontend/src/utils/programPlan.js"
  - "frontend/src/utils/formulas.js"
  - "frontend/src/utils/prSort.js"
  - "frontend/src/utils/statsFromHistory.js"
  - "frontend/src/components/prs/**"
  - "frontend/src/utils/sessionVolume.js"
  - "shared/record-rules/**"
  - "frontend/src/utils/restTarget.js"
  - "frontend/src/utils/exerciseDuplicates.js"
  - "frontend/src/utils/exerciseFilter.js"
  - "frontend/src/hooks/useRequireOnline.js"
  - "frontend/src/hooks/useGatedMutation.js"
  - "frontend/src/hooks/useMuscleMap.js"
  - "frontend/src/lib/historyReload.js"
  - "frontend/src/components/history/PullToRefresh.jsx"
  # The Log search: what Cancel and Back do there (the handbook's search paragraph).
  - "frontend/src/components/log/LogTab.jsx"
  - "frontend/src/components/log/ExerciseSearchScreen.jsx"
  - "frontend/src/components/log/searchRoute.js"
  - "frontend/src/components/log/starterExercises.js"
  # Member logins. The handbook now states, as fact, who can see and do what in a household --
  # so the code that decides those answers has to load this rule. Without these five, somebody
  # could change who a member may write to, or what an owner may do to a login, and never be
  # shown the page that promises otherwise.
  - "backend/src/main/java/com/worktrac/backend/membership/**"
  - "backend/src/main/java/com/worktrac/backend/person/**"
  - "backend/src/main/java/com/worktrac/backend/user/**"
  - "backend/src/main/java/com/worktrac/backend/account/**"
  - "frontend/src/context/**"
  - "frontend/src/components/profile/**"
  - "frontend/src/routes/SecureAccountPage.jsx"
  # The security notices' remedies, which the handbook's troubleshooting table repeats.
  - "backend/src/main/java/com/worktrac/backend/email/EmailService.java"
---

# The end-user handbook states these rules as fact

The Huddle Handbook (`frontend/src/components/help/HelpTab.jsx`) explains, in plain English, what this
code does. **If your change alters something in the left column, update the handbook in the same PR.**
Otherwise do nothing. Stale help is worse than none. Exactly what each line promises, with its
thresholds and pinning tests, is in the table in `docs/architecture/handbook-reference.md`: **check the
matching row there when you change one of these files.**

| The handbook tells users… | Decided by |
|---|---|
| est. 1RM: Epley, a single rep as itself, only the first 12 reps count | `EpleyCalculator`, `formulas.js#epley` |
| what ranks a PR (est. 1RM, reps, seconds), ties, and that a record marks the set that BEAT your best | `SetMeasures`, `formulas.js`, `prDetection.js`, `historyPrFlags.js`, `StatsService` |
| which records celebrate, "First <exercise>", "Your climb", and that detection works with no signal | `exerciseMetrics.js`, `prDetection.js`, `prCard.js`, `PRCelebration.jsx`, `NewPrCard.jsx` |
| runs, rides and rowing: which take a distance, the units, how pace reads and when it counts | `distance.js`, `formulas.js#speedMeasure`, `V177` |
| warm-up sets: tapping the number, what a W counts for and what it doesn't | `isWorkingSet` (`SetMeasures`, `formulas.js`), `SetNumber.jsx`, `lib/warmupMark.js` |
| what volume counts, and that a first workout is a baseline | `sessionVolume.js`, `SessionVolume.java` |
| badges: one color, the glyph names the record, a clock for a hold | `PrBadge.jsx`, `SetPillRow.jsx`, `historyHelp.js` |
| which exercises each PRs board measure skips | `statsFromHistory.js`, `prMeasures.js`, `chartHelp.js` |
| auto-close after 8 hours; editing a workout's times | `WorkoutSessionService`, `sessionTimes.js`, `PastSessionTimes.jsx` |
| rest timer: 90s target, freezes at 10 minutes | `restTarget.js` |
| what a chart dot is, the 26-week grid, the muscle map's counting | `exerciseMetrics.js`, `weeklyMetrics.js`, `consistencyGrid.js`, `muscleSets.js` |
| Free, Plus and Pro contents, the 90-day window, free export, who takes a client place ⚠️ also on `for-trainers.html`, `pricing.html` and `terms.html` | `SubscriptionService`, `BillingPlan.features()`, `QuotaService` |
| the muscle highlighter is off by default and the owner turns it on | `AccountController#setMuscleMap`, `useMuscleMap.js` |
| routines: when one counts as done, the end question, a routine's own page, the Free window on it | `RoutineRunService`, `EndWorkoutSheet.jsx`, `TrendsRoutinePage.jsx`, `routineRuns.js` |
| suggested weights: when one is offered, by how much, who has them on | `suggestedTarget.js`, `PersonService#suggestsWeights` |
| plates in How-to: which exercises, what a bar weighs, the household's list, the closest weight | `utils/plates.js`, `HouseholdPlates.jsx`, `AccountController#setPlates` |
| body weight: adults only, who sees it, one a day, turning it off deletes it | `bodyweight/**`, `BodyWeightPage.jsx`, `AppSettingsTab.jsx` |
| the Family page: what counts as together, each part, who has it, what never shows, Free | `utils/familyPage.js`, `familyAccess.js`, `FamilyPage.jsx` |
| targets in a self-paced routine: optional, where each set starts, how sets are counted | `timedSteps.js`, `formulas.js`, `routineProgress.js` |
| family routines: who changes, starts and copies; "Who's doing this?" | `RoutineService`, `RoutinesTab.jsx`, `useRoutineStart.jsx` |
| a routine you added from a link: updates from its creator, and what they keep | `RoutineUpdateService`, `RoutineUpdate.jsx` |
| timed routines and the player: defaults, rounds, cues, skip, idle end | `timedSteps.js`, `timedPlay.js`, `TimedPlayContext.jsx`, `components/timed/**` |
| how-to videos on your own exercises: who adds one, what a share and an update bring, Report | `OwnExerciseVideos`, `ExerciseComparison`, `ReportLink.jsx` |
| programs: making one, what counts, training days, reminders, sharing and updates | `programPlan.js`, `components/programs/**`, `utils/reminders.js`, `ProgramUpdateService` |
| following on your own phone: invites, Join, rejoin, connection lost | `routinegroup/**`, `push/**`, `groupRun.js`, `FollowPage.jsx`, `JoinRow.jsx` |
| what works offline and what needs a connection | `useRequireOnline.js`, `useGatedMutation.js`, `useStatsFromHistory.js` |
| import's required columns and defaults | `csvimport/**`, `export/**` |
| the Log page: starters, first-time weight, duplicates, search and Cancel / Back | `starterExercises.js`, `exerciseLoad.js`, `exerciseDuplicates.js`, `exerciseSearch.js`, `LogTab.jsx` |
| History: midnight workouts, reload and pull to refresh | `exerciseFilter.js`, `historyReload.js`, `PullToRefresh.jsx` |
| App Store app only: rest alerts, screen awake; on the web: how to install | `useRestNotifications.js`, `keepAwake.js`, `ClientConfigDto` |
| who sees, writes and manages what in a household | `membership/**`, `person/**`, `AccountRole` |
| Apple / Google sign-in, disconnecting, "last signed in with" | `SocialSignInService`, `socialSignIn.js`, `lastSignInMethod.js` |
| asking an AI: which apps, who is shared, what ends it | `aiconnect/**`, `ConnectPage.jsx`, `AiConnectionsSection.jsx` |
| which emails Huddle sends and what to do: security notices, AI app connected, household deleted, email changed (7-day link) | `EmailService`, `EmailChangeService`, `AccountDeletionService` |

⚠️ The handbook is also what `get_help` serves AI apps (`helpExport.test.jsx` regenerates
`help/huddle-help.json`), so a wrong line is told twice.

## Rules for the page itself

- **Derive, don't restate**: metric copy renders from `dotMeaning`, `barMeaning` and
  `MUSCLE_MAP_HELP.lines`. Never replace those reads with prose.
- **Section ids are API** (`/app/help#<id>`): `setup`, `people`, `logging`, `rest`, `time`, `own`,
  `routines`, `history`, `prs`, `trends`, `personal`, `settings`, `plan`, `data`, `ai`, `offline`,
  `trouble`. Grep before renaming one.
- **Keep the effect that scrolls to `location.hash`**; deep links open at the top without it. The in-page
  links are a different mechanism: don't unify them.
- **It works with no signal**: a route in the app, eagerly imported, with no runtime fetch. Never move it
  to the marketing site.
