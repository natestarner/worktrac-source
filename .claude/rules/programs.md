---
paths:
  - "backend/src/main/java/com/worktrac/backend/program/**"
  - "backend/src/main/java/com/worktrac/backend/routine/ProgramRoutines.java"
  - "frontend/src/components/programs/**"
  - "frontend/src/hooks/usePrograms*"
  - "frontend/src/lib/programEntries*"
  - "frontend/src/utils/program*"
  - "frontend/src/lib/programReminders*"
  - "frontend/src/utils/reminders*"
---

# Programs

Story, words and reasons: `docs/architecture/programs.md`. Released in 2.6 for every household, free
on every plan; `EarlyAccessFeature.PROGRAMS` stays as the kill switch. Pro's words still
say "assign a routine", until Nate decides how giving a program is sold.

- **`utils/programPlan.js` is the ONE place that decides what is next**, what is done and when it ends. The server
  keeps facts (`program_entries`) and never says what is next, so another way of choosing is a change to that file.
  A screen that works any of it out itself is the bug.
- **An entry names its workout, never its week.** Read the week off the program (`planOf`).
- Only a jump (GO_TO) holds a week's number, so moving the weeks can lead it elsewhere. That is rare,
  so the builder warns before such a save instead of keeping every place (Nate, 2026-12-31: warn, don't add complexity). `planOf` never leaves anybody with nothing next.
- **Somebody not doing a program is offered the program wherever its workout would start** (`StartProgram.jsx`): alone, it counts for nothing.
- **Everything somebody does is one durable entry** (`lib/programEntries.js`), never patched into the list: screens
  read the queue over it (`usePrograms`). Starting, stopping and training days are online-only.
- **A finished workout's entry carries its RUN's key**, so the end watcher and the timed review can both say it and it
  counts once. Only a run with something done in it counts.
- **A routine counts as each person's OWN next workout, or as nothing** (`programEntries.js#nextWorkoutAs`), however it was
  started. Done with somebody who started it from the program, it counts for who is behind too, and the missed one stays next
  (`workoutTogether`). Never for somebody who hasn't started the program, then or later (Nate, 2027-01-01). Only the workout tapped on a program's page or card is taken as tapped, for the one who tapped it.
  A program's own routine opened with nothing tapped (Log's card, Trends, a person switch) is shown as that next workout.
- `record` on the server refuses only what could never be right. A program deleted since is quietly nothing: a queued
  write must not block the queue.
- **Nothing is ever late.** A training day only says which day the next workout falls on.
- **The week somebody opened lives in the history entry** (`useOpenWeek`), one step however many weeks: Back, Forward
  and a reload keep it. Not `useState`; leave a page that is gone through `leaveFor`.
- **Nothing in it is changed, updated or deleted while somebody is doing one of its routines** (`RoutinesInUse`, `routines.md`).
- **Duplicate sends `copyOf`**: that program's own routines may be named in the save and are copied. Nothing anybody did comes along.
- **Started for somebody who can't see it, they get a copy of their own** (`ProgramGiving`; Nate, 2027-01-01), from whoever
  gives it and never whose it was: no client is ever in a program with another. Sets and reps go along, weights don't.
  An assistant gives the trainer's from the trainer's own page ("Start for clients"): seeing the page is enough there, and
  everybody ticked must be theirs to write for.
- One program at a time per person; starting another stops the first and keeps its place. Started for them again by
  somebody else they carry on there (`StartFor.jsx#stoppedPartway`, sent as `carryingOn`; Nate, 2027-01-02) unless a week is
  picked; finished begins again. Their own "Start again" is a restart.
- A routine inside a program (`routines.program_id`) is on nobody's list. `useRoutines` gives `routines` (the list) and
  `everyRoutine`: look a routine up by id in the second, or a program's workout "is gone" halfway through.
- **A program always has its own copy of every routine** (Nate, 2026-12-30): the server takes listed ones in on any save
  (`ProgramRoutines#takeIn`), and nothing done inside a program changes the Routines tab. Never save a workout that keeps a
  listed routine. A routine changed before that save waits in the program's draft (`heldEdit`).
- Compare a program's routine to a list by `listedRoutineId` too, or the same routine shows twice. The pick list names a
  routine once and never hides the person's own: edited in the program, it asks which version (Nate, 2026-12-31).
- **A routine a program's weeks name can't be deleted**, a finished program or somebody else's included (Nate, 2026-12-28), nor
  stop being Family while somebody else's program needs it. The server's refusal names every program; `useDeleteRoutine` says it first.
- **Reminders belong to the device** (`lib/programReminders.js`), are set only by `ProgramReminders.jsx`, and name what `planOf` says
  is next. iPhone and iPad app only, off until turned on.
- **A run keeps its program, name and week from when it opens** (V235), never updated: a rename, an edit or a delete
  leaves History as it was. The week is what the device showed (`weekNumber`, every time around counted).
- **What went up is `programResult.js#sinceTheStart` everywhere** (Trends' row, the program's page): the best set the first
  time against the best since, never the latest, from the program's own workouts.
- **Finishing a program has its own page, AFTER the save** (`ProgramFinish.jsx`; Nate, 2027-01-01), whichever way the last
  workout ended. It leaves out what History can't vouch for (`programResult.js`).
  The week a run keeps is the number it had THEN: removing or moving a week changes the numbers, so it only breaks a tie.
- **Making one is a draft** (`programDraft` in `AppStateContext`, changed only by `programDraft.js`), as a routine's is:
  a refused save loses nothing. A row keeps its workout's `id` wherever it moves, or what people did in it is lost.
- **A save sends the whole program, so whatever saves one reads it first** (the builder's save, every try of it, and
  Swap's "every time"). Somebody else's change is asked about, never replaced silently.
- **A listed routine's own numbers count its program copies' runs** (Nate, 2027-01-01: 2 + 1 is 3), on the server (`tallies`) and the
  device (`withProgramCopies`) alike; a program's own screens match by the copy's id. Delete a copy only through
  `ProgramRoutines`, which hands its runs to the listed one first.
- **The builder knows weeks, never "times"** (Nate, 2026-12-30): `asWeeks` writes them out and it saves `timesAround` 1.
  A week is the superset's box, and "+ Add routines" at its foot is the only way to add.
- A done workout is named by its entry (`slotName`): the program may hold another routine there by now.

## Week names and a week's own targets (V222, V223)

- **`utils/programNumbers.js#routineForSlot` is the one place a week's targets go over the routine's.** Log, the
  player, its review, the Watch and the routine's page all read the routine through it.
- **A week's `targets` are the person's own, its `plan` (V227) everybody's**, sets and reps only. The plan is the Target
  where they have no reps of their own, in the week or the routine (`planTargets.js`). The server holds a run to the
  person's own (`ProgramTargets.forRun`).
- A step with `weekTarget` never offers "Try …", never asks for "1 more rep for a PR", and keeps no weights from the
  review: a light week's numbers must not become the routine's.
- Swapping a routine out drops the targets its weeks had (they are for its exercises); the row that does it says so.
- **Null `weeks` or `targets` in a save keeps them** (older apps); `[]` clears them. Only who may edit the program sets
  them. Names, notes and the plan travel by link and update; nobody's own targets or weights do.

## Sharing, Explore, updates

- A shared program carries its routines whole and **none of the sharer's ids or routine codes** (`SharedProgramDto`):
  a program's link must not hand out links to the routines in it.
- The copy's routines live inside it (`ProgramService.createWithRoutines`, the one way to save a program and its
  routines together, in one transaction).
- `programs.version` moves when anything in it changes, a routine it uses included (`markProgramsChanged`): it is what
  tells a copy that its original has moved on. A routine inside a program never offers an update of its own.
- **An update never moves the person or undoes anything.** Workouts match by `source_workout_id`; one they added, or
  swapped for a routine of their own, stays; a workout that lands behind them is written SKIPPED (`ProgramPlace`), and
  so is one they put there themselves.
- One set of parts with a routine's link: `SharedLink.jsx`, `SharedCover`, `ShareLinkSheet`, `UpdateSheet`. The facts
  under a shared program's name are `programFacts`, for the page, Explore's card and the link preview.
