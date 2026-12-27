# Programs

Routines over several weeks. The invariants are in `.claude/rules/programs.md`; this is why.

## The shape

A program is weeks, each an ordered list of routines, done `times_around` times. That is what the programs people
follow look like: ten numbered workouts over two weeks, done two or three times, with rest days left to the person.
A week that repeats is the same week, so there is a last time to beat.

| Table | Holds |
|---|---|
| `programs`, `program_workouts` | The plan: its name, note, times around, and which routine is where |
| `program_people` | Who is doing it, since when, and their training days |
| `program_entries` | What they did: DONE, SKIPPED, UNDONE, GO_TO, each with a key and the moment it happened |
| `routines.program_id` | A routine that lives only inside a program |
| `program_gallery` | Programs on Explore |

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
- **Dates never run backwards on a device** (`programEntries.js#happenedAfter`): a clock behind the server's would put
  a workout before the "start over" that came before it.
- Two weeks away, the Log card offers the week again in one line.

## Doing one

The next workout is the ordinary routine card, first on Log, started by the one start (`useRoutineStart`). The run
remembers its slot (`run.program`), a family run for each person in it, and the end watcher or the timed review records
it. Done from the Routines tab instead, a routine is only a routine: the program doesn't claim it.

The workout that finishes a program ends on the program's card instead of the workout's: how many, how long, and what
got heavier between the first time and the last. It finds each workout's sets in History by routine and time, because
History names a run's routine and not its key. Log then says "Program finished" until it is done again or closed.
