# Programs

Routines over several weeks. The invariants are in `.claude/rules/programs.md`; this is why.

Everybody has them since 2.6, on every plan, making one included (Nate, 2026-12-27 and 2026-12-30). Before that a household was
switched on from the admin portal. The gate stays (`EarlyAccessFeature.PROGRAMS`): setting it back stops new ones being made
or added, and leaves the ones people have. Pro's words still say "routine"
("Giving one to a client").

## The shape

A program is weeks, each an ordered list of routines, with rest days left to the person. Older ones can also be done
`times_around` times; the builder writes every week out instead ("Making one").

| Table | Holds |
|---|---|
| `programs`, `program_workouts` | The plan: its name, note, times around, and which routine is where |
| `program_people` | Who is doing it, since when, and their training days |
| `program_entries` | What they did: DONE, SKIPPED, UNDONE, GO_TO, each with a key and the moment it happened |
| `routines.program_id` | A routine that lives only inside a program |
| `program_gallery` | Programs on Explore |
| `program_weeks` | A week's name and note, for the weeks that have one (V222) |
| `program_workout_targets` | One person's targets for a step of one workout, where that week has its own (V223) |

## What's next

In order, at your own pace. Next is the first workout not done or skipped, from the week they last went to. Rigid
calendars are the first complaint about programs in other apps, and people still ask for days, so training days are
optional and only say which day the next workout falls on. A missed day moves nothing and nothing is marked late.

The server stores facts and never "next". Nate asked for this to be easy to add to or change later (set dates, any
order, a shared calendar): each is another reading of the same facts in `utils/programPlan.js`, with no program to
convert. There are no unused fields for them now.

"Week 2" is the program's week, which can take longer than a calendar week: somebody training three days on a
five-day program is told "5 of 30 done" and about when they will finish.

- **GO_TO** is one entry for three things: repeat this week, go to another, start over. It forgets what was done from
  that week on. The workouts stay in History; weeks jumped over are left out of the count, not left to do.
- **Undo** is an entry too. Nothing is ever deleted, so a queued entry can land late, or twice, and mean the same.
- A GO_TO holds a week's number, and an edit can give the weeks other numbers: whoever jumped can find themselves in another
  week (Duet, 2026-12-31, F05). The builder says so before it saves, to somebody who jumped and wherever others are doing it.
  Keeping every place was built and taken out: too much code for how rarely it comes up (Nate, 2026-12-31). With the last week
  gone they are in the one now last (`planOf`), never with nothing next.
- **Dates never run backwards on a device** (`programEntries.js#happenedAfter`): a clock behind the server's would put
  a workout before the "start over" that came before it.
- Two weeks away, the Log card offers the week again in one line.

## Doing one

The next workout is the ordinary routine card, first on Log, started by the one start (`useRoutineStart`). It is on Log
once: "Start a routine" below leaves that routine out while it is next (Nate, 2026-12-28; `programRoutineId`). The run
remembers its slot (`run.program`), and the end watcher or the timed review records it.

**Which slot** (told to Nate on 2026-12-28, no answer yet): the workout tapped, for whoever tapped it. For anybody else in it, and for a routine
started on its own (the Routines tab, Siri, the Watch), it is their own program's next workout when this routine is that,
and nothing otherwise (`programEntries.js#nextWorkoutAs`). Never a later one in its place: the same routine can sit in
several weeks, and somebody may do it on purpose outside the program. "Not done after all" takes it back.

**Done together, it also counts for somebody who is behind** (Nate, 2027-01-01, "Both" on the card). Sam started the program,
missed Push Day and did Pull Day with Nate: Sam's page said "0 of 4 done". Now Pull Day is done and Push Day stays next
(`programPlan.js#workoutTogether`): their first one of that routine not done yet, never later than the one the other
started, and never in a week they jumped over. **Somebody who never started the program has nothing in it, then or after
starting later**: "you could do a routine months ago, start a program and it have a bunch of things already completed
which isn't right".

**The Watch** is sent the next workout first among the routines, on the Routines list or not (`WatchSync.jsx`), with
"Next in" and the program's name under it (`nextIn`; decided by Nate, 2026-12-28). A routine
done there with the iPhone locked arrives once, already ended, so its slot is worked out then, the oldest run first.
Accepted, because each is rare and "Mark as done" puts it right: if the same routine was done on another device meanwhile,
the slot is what this device thought was next; and a device that has never held the programs list counts nothing. If what is next
changes before the iPhone has heard of a start, the Watch is without that routine until it has.

The workout that finishes a program is ended like any other, and then a page of its own opens (`ProgramFinish.jsx`; Nate,
2027-01-01): how many workouts, weeks and hours, what got heavier between the first time and the last, and "What next?"
with doing it again or finding another in Explore. It opens after the save, so nothing on it can lose a workout, and every
way a workout ends leads there: End, a timed routine's Save, and a finish on the Watch. Done together, each person who
finished has a page. `useProgramAfter.js` works it out before the save, and also gives an ordinary workout's card its
"Week 2 done · Push Day is next". It finds each workout's sets in History by routine and time (one moved to another
day since by the program and week its run was started from), because
History names a run's routine and not its key. Log then says "Program finished" until it is done again or closed.

## Looking at another week, and Back

A week tapped in the list is a place of its own (`useOpenWeek`, on a program's page and on a shared one). It is kept in
the browser's history entry, not in the page, so a workout opened from week 4 and a reload both come back to week 4.

- The first week opened adds one step, and other weeks take that step's place. So Back returns to the page as it was,
  where the tap was, and the next Back leaves the program. Without the step, Back left the program from any week.
- Huddle's own arrow says where that goes ("← Week 2"). Picking the page's own week goes back over the step.
- A tapped week opens at its heading. At the top of the page a photo and an introduction fill a phone's screen, and
  the tap looked as if it had done nothing.
- When there is nothing to return to (the program was deleted, or a shared one became the person's own copy),
  `leaveFor` takes the step away too.
- The week is kept with whose program it is, so another person's page never opens on it.

## In History and on Trends

Nate, 2026-12-29: "For 2.6, could we at least get #2 in?" (which program a workout belongs to), then version A on the card,
with its database change.

- **History** has a second, quiet line under the routine's name: "Dumbbells at Home · Week 4". The whole label opens the
  program, and Back returns to that workout. A long name gives way, never the week. A deleted program keeps its words and
  has nothing to open.
- **The run holds them** (`routine_runs.program_id`, `program_name`, `program_week`, V235), written once when it opens. Reading
  them live from `program_entries` was turned down: a rename, a delete or a late entry would not reach a History already on
  a device, whose fingerprint counts none of those rows. The device sends the workout (`programWorkoutId`) and the week it
  was showing (`programWeek`, the second time around a two-week program is week 3); the server looks the name up, for
  somebody doing that program only. An older app sends no week and gets the workout's own. Runs from before have none.
- **Trends** has one row under the chart: the week, how much is done, "10 of 11 up since week 1". A finished program stays
  until another is started. Three exercises on that card were turned down: "Your exercises" is right below.
- **The program's page** has "Since week 1": each exercise done in it twice, its best set the first time against the best
  since (`programResult.js#sinceTheStart`). The best, not the latest, so an easy week never reads as going backwards; the
  same weight for more reps counts as up; nothing ever says down. Help from a machine, distance, holds the routine's
  clock ended and warm-ups are left out. It finds the workouts as the finish card does, so it covers programs begun before
  V235, and starting over begins it again. A workout ended with no signal joins in once it syncs, as everywhere on Trends.

**A finished workout, tapped,** shows the sets done in it that day (`FinishedWorkoutSheet.jsx`), in History's rows with their
records, to anybody who can see the program. "Open in History" is that day there, "See the routine" the routine really done,
which can be another than the program's. One marked as done, or not in History yet, has only the choices.

## Reminders

In the iPhone and iPad app, under the training days, off until turned on (Nate's plan, 2026-12-27). The device holds them
as its own notifications, so there is no server part, and none on the web. `ProgramReminders.jsx` sets them afresh
whenever what is next changes and whenever Huddle comes back on screen.

- **A setting of the device, per sign-in** (`lib/programReminders.js`), and of the person rather than the program: two
  devices reminding somebody would say it twice, and the next program picks up where they left it. Signing out takes the
  waiting ones back.
- **Each names the workout that is next now** (`utils/reminders.js`). A closed app can't work out a new one, so a workout
  done on another device is still named until Huddle is opened here.
- **Two weeks ahead, twelve at most.** iOS keeps 64 for the app and a timed routine may need 48. After two weeks without
  opening Huddle they stop, which is right for somebody who has stopped.
- People doing the same workout at the same time share one. A tap opens Log on that person.
- iOS is asked the first time the switch is turned on, never before, and the switch shows off once iOS says no.

## Making one

The + under Programs on the Routines tab makes one, as the + under Routines makes a routine (one + that asked which was
"misleading": Nate, 2026-12-30). The program builder is the routine builder's page with weeks for boxes, and shares its
parts: the top bar, the compact rows with grips, the add screen, the draft that outlives a refused save, a reload and Cancel. `programDraft.js` holds every change
as a pure function.

- **A length in weeks, and every week written out** (Nate, 2026-12-30: "how would you do week 1 twice? Wouldn't that just
  be week 2?"). A new program opens with four. It used to say "Do it all 3×" (`times_around`), which kept a gym plan one
  week long and which nobody could read; it also meant week 5 could never be lighter than week 1. The builder always
  saves `timesAround` 1. The column, and `planOf`'s laps, stay for programs made before: one opens with its weeks
  written out (`asWeeks`), the first time around keeping its workouts and what was done in them. Somebody already
  past that would lose their place; only test accounts had such a program when this changed, before 2.6 was released.
- **A week is a superset's box**, control for control (Nate, 2026-12-30: "Let's stay consistent with how we add
  routines"): its name opens its sheet, "+ Add routines" is at its foot and is the only way to add, and there are no
  three dots. Three things differ. Weeks close, because twelve open ones are a very long page, and a closed one names
  its routines. Their heads are grey, since orange there means something repeats. Nothing ungroups.
- **Filling the rest**: once the first weeks have routines and all later ones are empty, one button duplicates them into
  the rest, in turn. Duplicate on a week or a routine asks which weeks; a week takes the place of what is there and the
  button then says Replace.
- **Empty weeks aren't saved**, so Save asks first: fill them, or save as fewer weeks. The server closes up the gaps.
- **A program holds 364 workouts**, one a day for a year (it was 100, when a long one repeated). Measured on 2026-12-30
  with targets in every one, on a development machine: 0.8 seconds to make, 0.3 to save, 328 KB in the list. Twelve
  weeks of five is 60 KB.
- **A program always has its own copy of every routine** (Nate, 2026-12-30: "If you edit a routine inside a program, it
  just edits that specific program's instance of the routine, right?", then "Let's go with this"). See "Its own copies"
  below. "Make a new routine" on the
  add screen opens the ordinary routine builder in its place (`fromProgram` in the navigation state); saving it puts it
  in that week and comes back. What was ticked before goes in with it.
- **A routine a program's weeks name can't be deleted** (Nate, 2026-12-28): "we should tell the user that". Since
  2026-12-30 that is only a routine in a program not saved since: the one on the Routines tab that a copy was made from can
  go, and the copy's own menu has no Delete, because it is taken out in the program. Delete opens a sheet
  that names the programs in place of the question, each one a tap away (`useDeleteRoutine`). A finished program counts:
  its page still shows its weeks, and it can be done again. The app goes by this person's own list, which it keeps current. Another
  person's program comes from the server's refusal, after the question, because this device's copy of their list can be
  old and would block a delete that is fine. The refusal names a person only to a login that may see them. Turning
  Family off is refused the same way: it hands the routine to one person, and another's program would lose it.
- **A workout keeps its id** when it is moved or swapped, so what people did in it stays. Duplicating a week makes new
  workouts, with nothing done in them.
- **Swap for another routine**, from a workout's sheet on the program's page. Just this time starts the other routine in
  this place, and its entry keeps that name, which is how the page then calls it (`slotName`). Every time changes the
  program, wherever that routine comes up in it.

- **Nobody changes what somebody is in the middle of** (Nate, 2026-12-31 and 2027-01-01: "the easiest approach to all of
  these types of things is to just not allow editing while someone is doing it"). Edit, an update, Swap "every time" and
  Delete say who is doing which routine and stop there. Nothing repairs a run whose routine moved under it. How it is
  decided: `RoutinesInUse`, in `data-model-reference.md`.
- **Duplicate** makes a second program to change, with nothing done in it. The app sends the program as its builder would,
  with `copyOf`, so the server lets the save name that program's own routines and copies them: no second way to make one.
- **Add to a program**, in a routine's menu, opens that program's builder (or a new one) with the routine in its last week,
  nothing saved yet.

## Its own copies

Nate, 2026-12-30. Before, a program from Explore or a link had its own routines and one a person built used theirs, so
the same tap did different things in the two: an edit changed the routine everywhere, starting it with the family put its
routines on everybody's list for good, and a deleted program left them behind. Asking at every save ("only in this program,
or everywhere?") was turned down: it would still leave two kinds of program.

- **The server takes them in, on any save** (`ProgramRoutines#takeIn`): each listed routine a week names becomes a routine
  with this `program_id` and `source_routine_id`, once however many weeks have it. With it come its picture, its tags,
  everybody's own targets and exercise choices, and the weeks' targets, moved step by step. `Routine#isProgramsCopy` tells it
  from one that came by a link: no `source_version`. No table or column is new.
- **An older program changes over the next time it is saved, or started with somebody else.** Its workouts keep their ids, so
  nobody loses their place, their ticks or their history. Until then it works as it did.
- **A routine can be changed before the program is saved.** The builder's Done sends nothing: the change waits in the
  program's draft (`programDraft.js#changeRoutine`, `routineDraft.js#heldEdit`) and goes with its save (`routines` in
  `ProgramRequest`), in one transaction. New steps have ids below 0 until then, so a week can already have targets for them.
  Cancel in the program builder takes it all back.
- **One history.** Sets belong to the exercise and the person, so weights, records and charts don't know the difference. Trends
  names the routine once.
- **A listed routine counts the times it was done in a program too**, however the copy was changed (Nate, 2027-01-01: "you do it
  as a routine twice ... You do that routine through the program ... you've done it 3 times, not just two"). The run keeps the
  copy's id, which the program's own screens match by. `RoutineRunService.tallies` (the card, the Watch, the order of the list,
  "3rd time" at the end), the report and, on the device, `routineTrends.js#withProgramCopies` add them up through
  `source_routine_id`, which no edit changes. So nothing had to be stored or filled in for what was already done.
  - The copy shows the routine's numbers as well. Who was in last time stays its own, so the first start in a program
    offers everybody doing it.
  - **Before a copy is deleted** (its program, or its last week) **its runs go to the listed routine**
    (`RoutineRunRepository.handBack`), or 3 would become 2. That changes what History says about those workouts, so they get a
    new `row_version` in the same transaction.
  - Not for a copy that came with a program from a link, Explore or a trainer: its source is somebody else's routine.
- **The one on the list is still the program's next workout when it is started** (`RoutineDto.listedRoutineId`), because to
  whoever taps it that is the same workout. Siri and the Watch have the program's in its place, never both.
- **The list to pick from names each routine once** (`routineChoices.js`), so any program, one from Explore too, can have
  one of its routines in another week. A routine edited in the program has two versions then, and tapping it asks
  "Which Push Day?", says why there are two and which exercise differs (`RoutinePickList.jsx`). One never edited
  there never asks. Nate, 2026-12-31: "I want it to be clear to someone that isn't familiar with the app what is going
  on here. Why is there two routines, why is one different"; and of this answer, "Yes, very nice". Before that the list
  hid the person's own routine whenever the program had a copy; two lists, "In this program" and "Your routines",
  showed the same name twice without saying why.

## The note

In a long note, what follows the first empty line waits behind More, a line to a tip (`ProgramNote.jsx`; Nate, 2026-12-29:
"Looks great"). Huddle's own programs filled a phone with one block of text. Whoever writes it decides what always
shows; **Huddle's own keep who it is for and what to do if something hurts above that line.** It is plain text with no
column or format of its own, so an older app shows the same lines in full. A short note is never cut.

## Week names and targets

Approved by Nate, 2026-12-27, so that a plan written elsewhere, by a trainer or by somebody's own AI, fits without
being cut down: "Easy week", and 4 × 6–8 in week 1 where week 4 is 2 × 8 and lighter.

- **The same routine, other numbers.** The alternative, a copy of the routine for each week, gave twenty routines to
  change when one exercise did, and no last time to beat.
- **A week's targets replace the routine's, step by step.** A step the week says nothing about keeps its usual ones.
  They are for the step's own exercise; somebody who swapped to an alternative that week has last time's numbers.
- They sit on the workout and not the week, because a routine can come twice in one week.
- **The plan already says what changes**, so a step with a week's targets offers no heavier weight, and the timed
  review doesn't keep its weights for next time. Both write the routine's target, which other weeks go back to.
- Each person has their own rows. The sets and reps of whoever plans the program are also the week's plan
  (`program_workout_plan`, V227): the Target of anybody else doing it who has no reps of their own, in the family or
  from a link (Nate, 2026-12-28). The rules are a routine's, in `data-model-reference.md`, "A plan's sets and reps".
- **In a run together, everybody has the numbers of the workout it is for them** (`playSteps.js#routinesDoing`), since
  two people can be at different weeks. The Watch gets the next workout with its week's numbers, because starting it
  there counts as that workout.
- **An exercise put in another's place keeps each week's sets and reps, never the weight** (Replace in the routine
  builder, which says so). It is a new step, so the save names the one it took the place of (`replacesStepId`,
  `RoutineTargets#carryToReplacements`), and a program open in its builder does the same to its draft
  (`programDraft.js#carryReplaced`). Before, an easy week quietly went back to the usual sets (found walking eight
  weeks, 2026-12-29). Somebody who only wants another exercise for themselves has Swap with "Keep for next time".
- The target of the day is still written down when a run opens (`routine_run_targets`), from the week's numbers.
- A run says which workout it is (`programWorkoutId`), so the server can tell. An older app doesn't, and does the
  routine with its usual targets.

## Sharing one

A program's link is `/p/{code}`, and it does what a routine's link does: a page anyone can open, a picture in a text
message, a place on Explore, a copy that is the person's own. Every workout opens to look at before starting, because
"what am I signing up for" is the question a program raises. "Start this program" makes the copy and starts it, two
requests: if the second fails the copy is there, on its page, with Start on it. "Add it for later" is only the first.

The iPhone app opens it since 2.6.0, the first App Store version with programs (`native-apps-reference.md`, "The site
vouches for the app").

The routines come along inside the copy and stay off the Routines list: ten extra cards would bury the person's own.

Measured with 60 workouts, each its own ten-step routine (2026-12-27): 740 trips to the database, all but about 20 of
them the rows being written, one second on a laptop-sized server. The shared page is 15 trips and 194 KB.
`ProgramRoutines#loadWhole` and saving every routine before the first workout took a third off.

### When its creator changes it

The copy's page says "Huddle updated this program", and See what changed lists it. Nothing happens until the person
takes it, and then:

- what they have done stays done, and what comes next stays next. A workout added behind them is passed over, not owed;
- a workout they put in themselves, or swapped for a routine of their own list, stays as they made it
  (`ProgramChanges#isTheirs`: the program's copy of one of theirs);
- a routine they changed is replaced by the creator's version only if the creator changed that routine too, and the
  list says so beside it;
- times around follows the creator. A name or note the person rewrote stays.

A program is matched by its workouts (`program_workouts.source_workout_id`), so a creator can move one to another week
and it is still the one somebody did.

## Giving one to a client

Nate, 2027-01-01 ("19: looks good"). Where people can't see each other, a program can't be one for all of them: its page
says who else is doing it. So the start sheet lists everyone the trainer may write for, and each of them but whoever can see
the program already gets a copy of their own (`ProgramGiving`), made the way Add makes one from a link: the routines live in
it, the sets and reps come along, and weights don't, because the trainer's are the trainer's. No rule about who sees what
changed for it.

- **An assistant gives the trainer's own program** with "Start for clients" on the trainer's page (Nate, 2027-01-01). They can
  read that page but not write for the trainer, so for these accounts the server asks for reading the page's person and for
  writing everybody ticked. Nobody is ticked for them, and the trainer's own days aren't suggested. It shows only with a
  client to start; the program and the trainer's place in it stay as they were.
- It is **from whoever gives it**, by their name here, also when it was another client's program that was given on.
- Its routines are marked as assigned, so a client can't share them by link, as with a routine from Copy to.
- Given again, it is the copy they have, with their place, unless the trainer has changed the program since: then it is a new
  copy, and the old one is stopped. Stopped partway, they carry on where they were, and the sheet says where (Nate,
  2027-01-02); a week picked there, or a finished one, begins again. `copyOfId` is how the sheet knows that somebody is doing it already.
- From a shared link or Explore each of them adds it for themselves, so each is told when its creator changes it.
- "Let them know" follows Copy to's rules (`coaching-reference.md`) and shares its limit of one an hour.
