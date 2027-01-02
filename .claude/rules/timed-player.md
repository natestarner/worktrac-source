---
paths:
  - "frontend/src/components/timed/**"
  - "frontend/src/context/TimedPlayContext*"
  - "frontend/src/utils/timedPlay*"
  - "frontend/src/utils/timedReview*"
  - "frontend/src/utils/nextWeights*"
  - "frontend/src/utils/groupRun*"
  - "frontend/src/lib/timedPlayPersistence*"
---

# The timed-routine player, its review and follow-along

Full story, decisions and tests: `docs/architecture/log-screen.md`, "While the player runs someone's
routine", and `docs/architecture/follow-along.md`. Data rules for the save: `workout-data-model.md`,
"Timed routines: the review and save".

## The run

- **One run per device, wall clock only.** `TimedPlayContext` writes it to localStorage synchronously,
  keyed by account and LOGIN; `timedPlay.js#catchUp` moves it on from timestamps, never ticks.
  `persistedCompatibility.test.js`'s `timedRunV1` freezes the shape.
- The player logs nothing itself: it keeps `results[seg][personId]` for the review to save.
- Starting goes through `useRoutineStart` (`plays(routine)`), so each person gets their own run. A
  family run passes `firstPath: PLAY_PATH`.
- Rounds and sections are expanded at Start (`playSteps.js`), so each round has its own result.
  `segmentsOf` puts the between-rounds rest in place of the last step's rest; none between sections.
- **With several circuits, a run's step carries its own `circuit` and `rest`** (`playSteps.js`), and the run's `roundRest`
  is ignored for it. With one plain circuit neither is there, so older followers and saved runs are untouched.
  A snapshot is version 2 only with circuits (`docs/architecture/follow-along.md`).
- **While a person is in the run the Log page shows no routine card or Target line and starts no rest
  timer.** A set logged there marks the player's step saved (`markStepSaved`, only while `playing`),
  which stops the review logging it twice. Don't use `recordRoutineStepLogged` for it.

## Skip, End, Back

- A step left in its first 5 seconds is skipped (`SKIP_FLOOR_MS`); later, End keeps the time it ran.
- **End counts an Until done step under way as done, ticked or not**: deliberate (Nate, 2026-12-26), so ending
  needs no extra tap. The review can take it off. Not a bug.
- **Skip on a Countdown is always a skip**, past the rests between. On an Until done step it counts
  like Done, for everyone.
- **End pauses the clock while it asks; Cancel resumes it**, unless it was already paused. The step is
  judged at the End tap.
- A run waiting or paused for `IDLE_END_MS` ends at the moment it went idle.
- Back keeps a done step's earlier result aside (`undone`): a redo left as a skip gets it back; a redo
  done again wins.
- Ending stamps each person's run once (`stampRoutineRunEnded`) and waits for review. Discard ends
  everyone's routine and forgets the run; so does End when nobody has done anything yet
  (`timedPlay.js#nothingDone`), with no review.

## What it shows

- **A 0 target means none** (`playSteps.js#targetOf`): show a dash. Weight 0 stays 0 on a bodyweight or
  timed exercise.
- **Each round's step carries its own target** (`playSteps.js`, V176), so lanes, the Lock Screen and the
  Watch need nothing. A round left blank is a dash, never another round's number.
- **Lanes list everyone, always**; getting ready and resting show the NEXT step's target. **Solo is
  the exception**: one "Target" lane, only when there is a target.
- A check-in marks a person done; it saves and moves nothing. The Next bar's Done moves everyone on.
- **A phone on its side puts a family beside the clock** (`index.css`, landscape block), so every name is
  clear of the dock. `timed-player-layout.spec.ts`. One person gets a big picture beside a big clock there
  (phones only, `phone-sideways.spec.ts`), and what comes next is right of the controls.
- **The big picture is what MOST people in the run do** (`shownStep`; a tie is the routine's own). Only whoever
  does another has it named on their tile. A phone with one person shows that person's. Getting ready and resting
  show the next step's.
- **A name opens that person's sheet** (`PersonSheet`: their exercise with the alternatives behind Swap, Mark done, Drop out, Add someone); the check beside
  it is its own button. Dropped out, the tile stays in place, dimmed, and one tap rejoins, so it never needs a menu.
  Alone in a family routine there is no name to tap, so the routine list has "Who's doing this" with Add someone (Nate, 2027-01-01):
  only on the phone that started it, with nobody along on their own phone and somebody left to add.
  Somebody who checked the step first is still at it when it ends, so it is saved for them.
- **Swap in the player is today only, and covers the rounds still to come** (`swapFrom`, `run.swaps`). A round done
  keeps the exercise it was done with. Swaps live on the run, not the steps: a follower's steps are replaced each second.
- The routine list is to read, never to jump: rows are not buttons. Its boxes are `RoutineSection`, shared with the
  builder and the review; the workout shows once. A picture's corner counts the rounds really done, over the
  whole routine (`roundsDone`); the current round is told by the highlight and muted names, never a second mark.
- **The lock is on the run** (`run.locked`), so Back, a reload and the bar keep it.
- The finish shows only for a run that reached its end, once, before the review. Its Exercises count
  is exercises done.
- Minimized, the SessionBar is the mini player (`frontend-core.md`).

## Said aloud ("Voice cues")

Full story: `docs/architecture/log-screen.md`, "Saying the next exercise".

- **Off until turned on, and per device** (`lib/spokenSteps.js`), never per person. One switch, `SpokenSwitch`.
- The words come from `playText.js#spokenLine` for the page and the locked phone's alerts alike. Said once: a rest
  or the get-ready names what's coming, and the step then starts on its beep.
- **Huddle never speaks on a locked phone.** The words are the step alert's own sound (`native-apps.md`).
- Safari may report the page's own voice as an interruption: `isSpeaking` keeps that from pausing the run.

## The end: one page (`TimedFinish.jsx`), its numbers behind it (`TimedReview.jsx`)

- **One page ends a timed routine** (Nate, 2026-12-30): a card each for whoever did it here, one line that leads to the
  numbers, then Keep logging, Done and Discard. Nothing is asked after it. Don't bring back a celebration before it or
  "End this workout?" after it.
- **Done saves and ends the workout** of everyone whose open workout holds the run; Keep logging saves and leaves them
  open (`useRunReview.js#useSaveRun`). A workout the routine opened ends when the routine did (`workoutEndOf`).
- It says what was done: stopped early or nothing done, no "complete". The button is "Log reps", never "Add reps".
- A weight nobody knows puts "Add weights" in Done's place once (`run.reviewed`); after that a blank is an answer.
- A person added here is added with `stay`: no switch away, no Plus lock.
- The numbers save nothing themselves: their Done goes back to the page.
- One line per exercise, grouped by the builder's sections, each opening a sheet. No edit mode.
- Its lines per round are the builder's (`RoundLines.jsx`): change both sheets together.
- Swap there can cover some rounds and offers "Keep for next time", sent only when the page is saved (`lib/stepChoice.js`).
- A missing number is an empty box with "Add", never required and never in the warning colors. Edits go into the persisted run, so a reload keeps them.
- **It keeps weights for next time, never reps** (`utils/nextWeights.js`): as the person's own target, on saving, by
  `RAISE_TARGET`. Never fill a review from the last set. On a trainer's account only blanks are filled.
- **Lifting outside the routine never changes its weight**; it can offer one step up, once (`lib/outsideOffers.js`).
- Person pills only for two or more people this login may log for.
- Saving dispatches one durable `LOG_SET` per ticked round, then the End, so the End is behind its sets.
  Matched by the workout id the server answered (`sessionId` on the run's person); two phones'
  clocks disagree, so start times decide only while that answer is still queued.
- **Saving ends each person's routine at once** (`endRoutineFor`), so a reload can't bring the old card back.
- While it waits, the Log page shows "Routine to review" (never while editing a past session) and the
  bottom bar stays the playing bar.

## Following on your own phone (`FollowAlong.jsx`)

- **Leave is the only control.** `TimedPlayContext#act` ignores every action while `isFollowing`; no
  dead control anywhere, playing bar and tray included. The controls' place says who does.
- Leave goes to the person's OWN review, which offers Back to the routine until saved; reopening the
  link rejoins at the current step, with missed steps counted skipped.
- **Joining REPLACES the link's history entry**, or Minimize's Back joins again and reopens the player.
- After 10s without the starter it says it can't reach them, never "still going" while paused; after
  60s it offers "Continue on your own" (`goOwnWay`).
- The starter's phone lists who is on their own phone, under the names and with no sentence above
  (`StarterPresence`, `followerLines`), only when `play.role ===
  'starter'`. People who follow or left are `away`: off its lanes, skipped by Finish, and its review
  saves and discards nothing for them.
- "Can follow on their own phone." needs `hasOwnLogin`, only on a routine that plays.
- A routine already in this phone's player is Open on the Routines tab, never Join or Start.
- **Start asks about joining first** while somebody is doing that workout on their own phone (`useRoutineStart`'s
  `joinable`; Nate, 2027-01-01): two starts of one workout save it twice. Every page that offers Start hands it its list.
  "Start mine" tells the starter's phone they left (`startedTheirOwn`), and who left isn't offered Join again (`leftPersonIds`).
