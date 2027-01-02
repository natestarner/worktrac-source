# The Family page

`/app/family`, opened from the account menu. Rules: `.claude/rules/family-page.md`. Code:
`frontend/src/components/family/`, `frontend/src/utils/familyPage.js`.

## What Nate decided (2026-12-27)

- Family data gets **its own page**, opened from the **account menu** on every screen size, first in
  the list. Not a sixth tab, and not in the row of names: "then the tabs themselves don't really apply
  to it".
- It is called **Family**, with a **house**. A cluster of circles was turned down: "it competes with
  the Huddle icon".
- For **Free and Plus**. **Pro is left out**; a trainer's "Clients" page would be its own design.
- The menu item is the only way in. Turned down: a card after the update, a line at the top of
  History, a Monday card on Log, a Home Screen widget.
- **Version A, calm**: Time together, This week, Since they started, then the journal, in which a
  milestone, a first time and "a year ago today" are rows and not cards.
- A **family goal** waits (it needs a table). A favorites card was left out.
- On Free, Nate left the choice to us: the same page over the last 90 days.

## Choices made while building, which Nate has seen but not ruled on

- "Last 12 months", not "this year": the card would empty itself every January 1.
- This week counts each person's workouts, and says "Together twice" under the number.
- Since they started: the weighted exercise a person has done on the most days whose best is above
  their first, first to best. Someone who only trains at bodyweight gets their most-repeated one in
  reps. Holds, distances and assisted machines are skipped: more is not plainly better there.
- Several PRs or first times in one workout are one row. First times start counting once someone has
  three workouts behind them, or everything a new person does is a first.
- "A year ago today" shows when the family did something together that day, or when two or more of
  them trained. One person's workout a year ago is theirs to find in History.
- Milestones are the 10th, 25th, 50th, 100th, 150th, 200th, 250th, 300th, 400th, 500th, 750th and
  1,000th workout together.
- A row opens that workout in that person's History, or that exercise in their Trends, and switches to
  them: both screens are one person's.
- From 900px the three cards sit beside the journal and stay in view.

## How it is worked out

Nothing is asked of the server. The page mounts one `PersonFeed` per visible person (the pattern of
`WidgetSync.jsx`), each reading `useStatsFromHistory`, which is that person's History on the device
with the sets still waiting to sync folded in. `utils/familyPage.js` turns those into the four parts.

**Together** is two or more people on this device whose routine runs share a group key
(`routine_runs.group_key`, V141: the routine was started for all of them from "Who's doing this?",
or someone joined on their own phone). History sends it as `HistoryRunDto.groupKey` (format 5). A key
only one person here carries is not together: the other person is nobody this sign-in can see.

The workout in progress is the device's own copy while any of its sets waits to sync, and that copy
has no `runs`. `runsIn` gives it the runs History already had for it plus what each waiting set says
of itself (`set.routineRun`, the run the device named at the start). Without that, a routine started
for two people with no signal was two separate workouts until the next sync, and one workout after:
`parity-family-page.spec.ts` fails in all three degraded modes when it is removed.

A workout's length is the longest any one person was in it, never the sum.

## The one database change

`V225__add_group_key_to_routine_runs_person_index.sql` adds `group_key` to the columns
`IX_routine_runs_person_id_routine_id` carries, because History reads a person's runs from that index
and would otherwise look each one up in the table. Nate approved exactly that on 2026-12-27. **225
is a working number**: programs and other work after 2.5 hold the numbers below it, and Flyway here
refuses a lower number arriving after a higher one. Renumber it to the next free one when this lands.

`HistoryEpoch.FORMAT_VERSION` went from 4 to 5, so every device downloads its History once more
after this ships (measured for 2.4: `docs/architecture/history-sync.md`).

## Degraded conditions

- No signal, weak signal, Offline mode: the same page (`parity-family-page.spec.ts`), with Trends' line about how old
  its numbers are (`OfflineDataNotice`), going by the person whose History is the oldest.
- A device that has never held somebody's History, with its fetch paused or failing: that person is
  named ("Sam's workouts need a connection the first time, so they aren't counted here yet") and left
  out of every number, instead of being drawn as not training. With nobody's: "Family needs a
  connection the first time". On the register in `.claude/rules/resilience.md`.
- A device still holding History from before format 5 has runs without group keys until its next sync
  (the format change makes that one a full download). Until then nothing reads as together, and Time
  together shows its starting line. It corrects itself on the first sync; nothing is stored wrongly.
- Up to six people's History is warmed for offline (`MAX_WARMED_PEOPLE`). In a bigger household the
  others load when the page opens.

## Not checked

A real iPhone or iPad, Safari, VoiceOver, large text.
