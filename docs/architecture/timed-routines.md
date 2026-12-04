# Timed routines

Designed with Nate on 2026-12-03 (plan doc "Huddle: timed and cardio steps in routines"). This file
grows as the pieces land; the invariants a change must not break are in
`.claude/rules/workout-data-model.md`, "Timed routines".

## What it is

A routine has a type. **Standard** is every routine that existed before: today's editor (targets
hidden, because they cluttered it) and today's Log flow, unchanged. **Timed** is a routine a
full-screen player runs step by step: a countdown, a progress bar, what's up next, rest between steps.
Typical uses are a cardio circuit, a HIIT session, or a plan an AI wrote ("bike 5 min, 3 x 15
push-ups, rest 1 min ...").

Decisions:

- **One set per step** (Nate). To do an exercise twice it is in the routine twice; a Duplicate button
  makes that one tap. So a step has no sets count and no rest between sets.
- **A step is Timed or Until done.** "Crunches" has reps, not minutes: an Until done ("open") step
  shows its target and waits for Done. A step with neither is *not configured*: the editor flags it,
  and the player runs it as Until done rather than refusing to start.
- **Rest is on the step** ("rest after: 1:00"), not a Rest exercise in the list. A Rest exercise would
  show up in the picker, History, records and the AI connector, and a step with no exercise breaks
  every query that joins a step to its exercise. The editor and player still draw it as its own row.
- **The player only records; the review is the logging.** Each person gets a review prefilled with
  what happened, edits it, and saves through the ordinary durable log path.

## Data

`routines.routine_type` (V127) and four nullable columns on `routine_exercises` (V128):
`step_mode`, `target_duration_seconds`, `rest_after_seconds`, `target_note`. The V77 weight/reps
target is reused for a step's reps and weight. All of a step's timed settings travel as one
`StepPlan` (Java) / `STEP_SETTING_FIELDS` (client).

### Older app builds

`RoutineService.update` rebuilds a routine from the request ("the request is the whole truth"). An
App Store build from before V128 cannot send step settings, so a rename on an un-updated iPad would
have wiped every time in a timed routine. The request's `routineType` is the marker: present means a
current client (whole truth); absent means an older build, and then the routine keeps its type and
each requested step takes the settings of the first unused existing step with the same exercise
(`LegacyStepCarryOver`). The client also omits the type for a routine read from a list cached before
the field existed. Routine saves are online-gated (never queued), so the guard needs no outbox case.

### Room for cardio

Cardio machines arrive as ordinary duration exercises. Distance, calories, incline and speed come
later as more nullable columns, more `StepPlan` fields and more optional request fields. Nothing has
to be reinterpreted or migrated: no existing column changes meaning, and an older build's save keeps
the new fields through the same carry-over.
