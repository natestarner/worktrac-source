# Exercise Favorites Redesign — Decision Log

Rationale behind the exercise-model rebuild on branch `feat/exercise-favorites-overlay`. This
records **why** the decisions were made, so future work doesn't re-litigate them. It is a
decision log, not a how-to.

## Why this change

The old model shipped a fixed set of "system" exercises (rows with `account_id IS NULL`) that
were **eagerly loaded and listed in full** on every screen (Log, New Routine, App Settings),
alongside account-created ones. Customizing a system exercise meant **fork-on-write** (editing
it silently cloned an account-owned copy and re-pointed the household's logged sets). As the
catalog grows this dump-everything approach doesn't scale, the system-vs-user distinction
confused users, and the fork machinery was the riskiest code in the app (it mutates logged
history).

Goal: make the catalog **searched, not dumped**; let each **person** curate what they see by
**favoriting**; and personalize exercises without ever mutating shared rows or logged history.

## The model we landed on

- **Log picker** shows only a person's own list — their **favorites ∪ previously-logged**
  exercises — grouped under **"Favorites"** and **"Other Previously Logged"**. The full
  catalog is reached by **search**. Plain pills (no per-pill star); favoriting happens on the
  exercise screen.
- **Favoriting is per-person**, a lightweight pointer (`person_exercise`). It never copies the
  exercise row.
- **Preloaded ("system") exercises are immutable** — you favorite them or not. To customize,
  you personalize (below) or add your own. Editing/deleting a global is rejected (403).
- **Personalization is a per-person overlay** that never touches the shared exercise row:
  a per-person **category** assignment and per-person **custom setup fields** (values stored
  inline on the overlay row, so the shared `setup_values` table is untouched).
- **Categories are per-person, user-created.** Exercises ship **uncategorized**
  (`exercises.category_id` made nullable); a person builds their own categories and files
  exercises into them. "Recommendations" = the seeded global category names, offered as
  one-tap starters. (**Superseded 2026-07-17 — see the update entry at the bottom: categories
  are replaced by shared, free-text, many-to-many tags.**)
- **Only user-created exercises can be renamed/deleted**, and that happens on the exercise's
  own screen — the ⚙ **"Customize this exercise"** modal — which shows a **"Created by you"**
  vs **"Preloaded exercise"** badge so it's obvious why the option is/ isn't there.
- **App Settings has no exercise UI** — just a per-person category manager, units, and export.
  Creating a custom exercise lives on the Log picker / routine modal ("+ Add your own
  exercise"), always available (no search required); it auto-favorites on create.

## Key decisions & rationale

- **Favorites are per-person, not per-household.** → Matches the app's core rule that each
  person's in-progress state and data are separate; one person's list shouldn't clutter
  another's.
- **A favorite is a pointer, not a copy.** → You don't need a private row just to have quick
  access to something. Copying would proliferate near-identical rows and, combined with
  per-person favorites, would force per-person exercise ownership (a much bigger change).
- **Retire fork-on-write; preloaded exercises are immutable.** → Forking existed only to let a
  household privately rename/hide a shared exercise. In the favorites model, "hide" = don't
  favorite, and "customize" = the overlay or "add your own" — so the risky history-re-pointing
  is no longer needed. Existing forked rows are kept as valid personal exercises; nothing new
  ever forks.
- **Personalization as a per-person overlay (category + custom fields).** → Achieves "make
  this mine" without mutating the shared row or logged sets. Per-person storage lets custom
  field values live inline, so we never touch the sensitive `setup_values` table.
- **Pure user categories; exercises ship uncategorized.** → Don't impose a shared taxonomy;
  let people organize their own picker. The seeded global categories survive only as
  recommendation names. `category_id` is made nullable rather than dropped (non-destructive).
- **Client-side search for now.** → The catalog is small/lightweight enough that loading it
  once and filtering client-side is simpler than a search endpoint. Threshold to go
  server-side: low-thousands of rows, or media/metadata-heavy rows, or ranked/fuzzy search.
  Built behind the hook/API layer so a `GET /api/exercises/search` can drop in later.
- **Auto-favorite on create and on routine-add.** → An exercise you just made or put in a
  routine should appear in your picker without a separate step. This is also what makes the
  three "show in Log" cases collapse to just favorites ∪ logged. (**Routine-add superseded 2026-12-26:** it
  filled Favorites with exercises nobody had starred, so a routine stars nothing now.)
- **Rename/delete only on user-created exercises, on the Customize screen.** → Object-centric:
  everything about an exercise lives on its own screen. Deletes/renames are rare and always
  reachable via search, so a slightly deeper path is fine — and it lets App Settings drop the
  redundant exercise list entirely.

## Explicitly rejected / deferred

- **Rename/delete of *any* exercise via fork-or-re-point (per-person).** Considered letting
  users rename/delete system exercises too, by forking a personal copy and re-pointing their
  logged sets (merging on a name collision). **Rejected** because it re-introduces the exact
  logged-set re-pointing we removed (history/PR integrity risk) and would either pollute the
  shared household catalog or require making exercises person-scoped. If ever revisited, the
  safer path is a per-person **display-name + hidden** overlay (alias/hide) that never mutates
  logged data — same end-user result, no re-pointing. Not built.
- **Trends "category balance" chart** still keys off the legacy shared category (muscle group).
  Null-guarded so uncategorized user exercises fall under "Uncategorized" instead of crashing,
  but it does **not** yet reflect per-person categories. Flagged for future rework.
- **Base vs. overlay setup fields on your own exercises.** A user-created exercise can carry
  base fields (from creation) *and* per-person overlay fields; both render identically as
  value pills. Accepted as a minor, invisible-to-user wart rather than special-casing it.
  (**Superseded 2026-07-16 — see the update entry at the bottom: shared "base" setup fields
  (System A) were removed; all setup fields are per-person now, so the wart is gone.**)

## Data model & migrations

New tables (Flyway V19–V24):

- `person_categories` — per-person, user-created categories.
- `person_exercise` — the per-person overlay row: `is_favorite` + `person_category_id`
  (favorite state + category filing), one per (person, exercise).
- `person_exercise_fields` — per-person custom setup fields (value stored inline).
- `exercises.category_id` made **nullable** (exercises ship uncategorized).
- Backfills: seed each person's categories from their account's existing categories; favorite
  every exercise already in a routine (so existing routines/logged exercises keep showing).

The old `forked_from_id` column and any existing forked rows are kept for historical data but
are never triggered again. Logged sets, history, PRs, and exports are untouched by all of this.
(**Superseded 2026-07-16 — see the update entry at the bottom: the `forked_from_id` column and
the whole fork-on-edit code path have now been removed.**)

The PR board and Trends stopped surfacing the legacy per-exercise category and were made
null-safe (user-created exercises have no base category).

## Status

- Branch `feat/exercise-favorites-overlay`.
- Backend `mvn verify` green, including `ExerciseFavoritesTest` (favorite isolation across
  people/accounts, logged-shows-in-picker, custom-field isolation, category filing,
  recommendations, routine auto-favorite, global edit/delete rejected, PRs safe for
  uncategorized exercises) and all pre-existing suites.
- Frontend build, lint, and tests green.

## Update — 2026-07-16: fork-on-edit machinery removed (V25)

The favorites rebuild retired fork-on-edit but deliberately *kept* the `forked_from_id`
column and the re-pointing helpers around for historical data (see the note in "Data model &
migrations"). They were never triggered again — nothing ever set `forked_from_id`, so it was
`NULL` on every row and the visibility query's exclusion subquery was a permanent no-op.

That dead scaffolding has now been removed (behavior-preserving):

- **Migration `V25__drop_forked_from_from_exercises.sql`** drops the
  `IX_exercises_forked_from_id` index, the `FK_exercises_forked_from` FK, and the
  `forked_from_id` column.
- `Exercise.forkedFrom` (+ getter/setter) removed; `ExerciseRepository.findVisibleToAccount`
  simplified to "every global exercise ∪ this account's own."
- The unused fork re-point helpers removed:
  `SetupValueRepository.findByField_IdAndPerson_IdIn` + `SetupValue.setField`,
  `WorkoutSetRepository.findByPerson_IdInAndExercise_Id` + `WorkoutSet.setExercise`,
  `RoutineExerciseRepository.findByExercise_IdAndRoutine_Person_IdIn` +
  `RoutineExercise.setExercise` (all had zero callers).

Rationale: with more people onboarding, keep `main` lean — dead history-re-pointing code is
exactly the kind of risky-looking scaffolding worth deleting once it's provably unreachable.

## Update — 2026-07-16: setup fields are now per-person only (V26–V28)

The original model kept **two** setup-field systems side by side: shared field *names* on the
exercise (`exercise_setup_fields`, seeded for the 14 system exercises) with per-person *values*
in `setup_values` ("System A"), plus fully per-person fields with name+value inline on the
`person_exercise` overlay (`person_exercise_fields`, "System B"). The two rendered identically
as pills (the "wart" above), and two different modals each wrote to a different store.

That is now collapsed to **one system: all setup fields are per-person** (System B). Rationale:
with more people onboarding, one clear model ("your fields on your exercises") beats a hidden
shared/overlay split; it removes a whole table, DTO field, and editor modal.

- **Migrations:** `V26` back-fills every entered `setup_values` row into
  `person_exercise_fields` (creating the `person_exercise` overlay row as needed, preserving
  name/value/sort order) so no real data is lost; `V27` drops `setup_values`; `V28` drops
  `exercise_setup_fields`. Seeded base-field *names* a person never entered a value for are
  intentionally not carried over.
- **Backend:** deleted the `setupvalue` package and `ExerciseSetupField*`; removed
  `Exercise.setupFields`, `ExerciseRequest.setupFieldNames`, and `setupFields` from
  `ExerciseDto`/`PersonExerciseDto`; account-deletion now cascades via
  `person_exercise/person_exercise_fields`.
- **Frontend:** deleted `api/setupValues.js` and the System-A `SetupFieldEditorModal`; removed
  the base-field section from Add/Edit exercise and the System-A pills + fetch from
  `ExerciseDetail`; the per-person fields (still on the `.../custom-fields` endpoints) are the
  only setup-field UI.
- Backend `mvn verify` (87 tests) and frontend Vitest (98 tests) green.
- **Deferred:** renaming the per-person `/custom-fields` endpoints to `/setup-fields` (pure
  cosmetics, larger cross-stack ripple) — left for a follow-up.

## Update — 2026-07-17: categories replaced by tags (V29–V33)

Per-person categories (a single category per exercise) were too rigid — a Romanian deadlift
is legs *and* hamstrings *and* a hinge. Categories are replaced by **tags**: a shared,
per-account, free-text vocabulary applied to exercises **many-to-many**, per person.

Decisions:
- **Shared vocabulary, per-person assignment.** Tags belong to the account (everyone picks
  from the same free-text set — `GET /api/tags`), but which exercises each *person* tags stays
  per-person (`person_exercise_tags`). Consistent with the app's per-person overlay model.
- **Free-text, created on the fly.** Applying a tag by a name that doesn't exist yet upserts
  it into the account vocabulary (`TagService.getOrCreate`, case-insensitive de-dup via DB
  collation). No curated list, no "recommendations".
- **Both category systems removed.** The legacy account/global `categories` taxonomy AND the
  per-person `person_categories` are dropped — tags fully supersede them.
- **Trends "category balance" chart removed** (it keyed off the legacy category; a set can now
  belong to multiple tags, which breaks the 100%-stacked framing). CSV export's old "Category"
  column (which also had a latent NPE) becomes a per-person **"Tags"** column.

Migrations: `V29` creates `tags` (account-scoped, `UNIQUE(account_id, name)`); `V30` creates
the `person_exercise_tags` join (both FKs cascade); `V31` back-fills tags + assignments from
`person_categories`; `V32` drops `person_categories`; `V33` drops `exercises.category_id` +
the legacy `categories` table. Backend `mvn verify` (84 tests) and frontend Vitest (98 tests)
+ build green.

Rationale for the whole three-part cleanup (fork removal, setup-fields → per-person, tags):
onboarding more household members meant lock-in on a lean, single-model data layer with no
dead scaffolding.

## Update — 2026-07-17: system exercise library expanded 15 → 111 (V34)

The original 15 seeded system exercises (V7/V16) were too sparse to be useful once the
favorites/search model above shipped — the whole point of "searched, not dumped" only pays
off with a catalog worth searching. `V34__expand_system_exercise_library.sql` grows the
shared (`account_id IS NULL`) library to 111 entries at the same naming granularity already
established (equipment/variant prefix + movement, e.g. "Barbell Bench Press" vs. "Dumbbell
Incline Bench Press"), including a proper set of dedicated machine variants the original
seed was missing almost entirely (Machine Chest Press, Smith Machine Squat, Assisted Pull-up
Machine, etc.).

Two existing entries were renamed to disambiguate from new siblings, following the same
precedent V16 set: `Tricep Pushdown` → `Cable Tricep Pushdown`, `Deadlift` → `Barbell
Deadlift`. Both renames are scoped to `account_id IS NULL`, so any household that already
forked/personalized one of these keeps its own copy untouched — consistent with "preloaded
exercises are immutable" above (this only touches the shared row's display name, not any
person's overlay).

Sourcing decision: hand-curated rather than imported from an external exercise database
(e.g. `free-exercise-db`) — the existing names follow a specific convention an imported
dataset would need heavy renaming to match anyway, and the schema no longer carries
category/muscle-group metadata (dropped in V33) for such a source to populate.

Pure data migration — no schema, API, or frontend changes. Backend `mvn verify` (84 tests)
green.

## Update — 2026-07-17: forgiving, ranked search + a distinct results list

With the catalog now at 111 entries (see previous update), the original exact-substring
matcher (`name.toLowerCase().includes(term)`) was too strict: it's word-order sensitive, so
`"barbell squat"` didn't match `"Barbell Back Squat"` even though both words are present.
Results also rendered as the same wrapped-chip layout used for the Favorites/Other
Previously Logged sections, making curated picks and search matches hard to tell apart.

This directly touches the **"Client-side search for now"** decision above, which named
"ranked/fuzzy search" as one trigger for going server-side. Decision: **stay client-side.**
Ranking is a pure sort over an already-in-memory array of 111 rows — negligible cost — so the
threshold that decision meant to guard against (query latency/complexity at a much larger
scale) isn't in play yet. Revisit if the catalog grows another order of magnitude or the
matching logic needs data (e.g. muscle group/equipment) that isn't already client-side.

Changes:
- `frontend/src/utils/exerciseSearch.js` — new shared matcher: splits the query into
  whitespace tokens and matches if every token appears anywhere in the name (order-
  independent), ranked exact-prefix > contiguous-substring > scattered-tokens. Replaces the
  logic duplicated between `ExercisePicker.jsx` and `RoutineFormModal.jsx`.
- `frontend/src/components/shared/ExerciseSearchResults.jsx` — new shared component:
  search results now render as a single-column list (one exercise per row, matched text
  highlighted), visually distinct from the chip-based Favorites/Other Previously Logged
  sections. Used by both the Log picker and the routine builder's exercise search.
- Frontend Vitest (incl. new `exerciseSearch.test.js`) and Playwright e2e (incl. a new
  reordered-query case) green.

## Update — 2026-08-06: search/tags UX on History and PRs, plus a picker-membership bug fix

Added tag display + search/tag filtering to the History and PRs tabs, PR-at-the-time markers
in History, click-to-filter from a History row or PR row, a "View full history" deep link from
the exercise detail screen into filtered History, and per-tab ephemeral filter state that
clears on navigate-away/person-switch. All client-side/frontend — no schema or API changes for
this part. New: `frontend/src/components/shared/ExerciseFilterBar.jsx`,
`frontend/src/hooks/useExerciseFilter.js` + `useExerciseTagMap.js`,
`frontend/src/utils/exerciseFilter.js` + `historyPrFlags.js`.

While testing that feature, found and fixed a real bug in **this decision log's own core
mechanism**: the "picker = favorites ∪ previously-logged" model above was quietly out of date
even before this PR — it had already grown two more union terms (noted, per the 2026-07
persistent-note work) that were never reflected here, and this PR's testing surfaced that
**tags and custom setup fields never got the same treatment when they shipped**, so
`PersonExerciseService.listForPerson` was still only checking favorite/note/logged.
Practical effect: tagging (or adding a custom field to) an exercise you'd never
favorited/logged/noted applied successfully server-side but could never be displayed anywhere,
permanently — not a refresh-timing issue, the exercise genuinely never entered the one list
that carries tags to the frontend. Fixed by adding `!pe.getTags().isEmpty()` and
`!pe.getCustomFields().isEmpty()` to that union. Full root-cause narrative and the general
"any future personalization field needs this too" rule: CLAUDE.md's 2026-08-05 Resolved
Incident entry.

**Corrected statement of the rule** (supersedes "favorites ∪ previously-logged" above and the
2026-07 note-only update that partially corrected it): a person's Log picker =
**favorited ∪ noted ∪ tagged ∪ has-a-custom-field ∪ previously-logged**. Any new per-person
personalization field added to `PersonExercise` in the future must join this union too, or it
will reproduce this exact bug.

Backend `mvn verify` (186 tests, incl. 4 new picker-membership cases in
`ExerciseFavoritesTest`), frontend Vitest (558 tests, 61 new/changed), and Playwright e2e (67
specs, incl. a new `history-filter.spec.ts` and a regression case that deliberately tags
before ever logging) all green.

## Update — 2026-08-07: Trends expanded; the category-balance chart stays gone

Trends grew from 3 stat tiles + 2 bar charts + 1 est.-1RM line into rep-max records, a
per-exercise metric switcher (Est. 1RM / Top weight / Volume / Best set / Reps), a weekly
Volume/Sets/Reps switcher, a consistency heatmap, and a recent-PRs card. No schema change —
everything is derived from sets already stored. Full narrative: `docs/architecture/trends.md`;
invariants: `.claude/rules/trends.md`.

**This does NOT revisit the 2026-07 decision above to remove the "category balance" chart.** That
chart was dropped because it keyed off the legacy `categories` taxonomy, and because a set can now
carry multiple tags, which breaks a 100%-stacked framing. Nothing here reinstates it, and the
`--chart-cat-*` categorical palette in `index.css` remains unused. Its natural successor is a
muscle-group breakdown (the biggest remaining gap versus Hevy/Boostcamp), which was **deliberately
scoped out** on 2026-08-07: it needs a `muscle_group` column on `exercises`, and it would
re-introduce a structured taxonomy that `V33` deliberately dropped in favour of free-text tags.
That's a decision to revisit on its merits, not a migration to write casually. The other scoped-out
items — body-weight tracking, workout duration, RPE, and a cross-person household view (which would
breach per-person isolation) — are recorded with their reasoning in `docs/architecture/trends.md`.

Two pre-existing bugs were fixed along the way: logging a set never invalidated the trends query
caches (only `prs`/`history`), so with `staleTime` at 60s a first-ever set left Trends reading "No
workouts logged yet"; and the range-empty state showed onboarding copy to anyone whose *selected
range* was empty, telling a lapsed user with years of history they had never trained.

Backend `mvn verify` (205 tests), frontend Vitest (615 tests), and Playwright e2e (72 specs, incl.
a new `trends.spec.ts`) all green.

## Update — 2026-08-08: two of yesterday's Trends additions walked back; PRs board gets a sort

The 2026-08-07 entry above added five things to Trends. Two of them turned out to be duplicating
surfaces that already existed, and are now removed. That entry stands as written — this is what
changed since, not a correction of it.

**Recent PRs is gone.** Its rows repeated the PRs board row-for-row: same exercise, same
weight × reps, same date. That wasn't a rendering accident — a PR set in the last 30 days *is*
that lift's all-time best, so the two lists are the same rows by construction. The card's one
genuinely distinct piece of information, the delta versus the previous best, was never displayed.
Rather than teach it to show deltas, the question moved to the board as an ordering: "what got
better lately" is a *sort* of the PRs you already have, not a second list of them. `buildRecentPrs`,
`RecentPrDto` and `TrendsOverviewDto.recentPrs` went with it.

**The rep-max table is gone, replaced by one Epley-based "Best est. 1RM" row.** The intent was to
keep just the 1RM and drop 3/5/8/10/12. Reading the code first showed the "1+ reps" row wasn't a
1RM at all: `buildRepMaxes(1)` ranked on **raw weight** using the same `isBetter(weight, reps, …)`
comparator over a candidate pool its `reps >= 1` filter never narrowed — byte-for-byte the same
record as `heaviestWeight` two rows below it. Epley appeared nowhere in that table. The replacement
row genuinely disagrees with `heaviestWeight` (185 × 8 → ~234 lb beats a 225 × 1 single), skips
weight-0 sets rather than routing them through `comparableLb`, and always names the set behind the
estimate so a number above your best actual lift doesn't read as a bug.

**The PRs board is now sortable** — Most recent (default), Name A–Z, Best est. 1RM — stored per
person in `AppStateContext` alongside the Trends metric switchers, so it survives a person switch.
That is deliberately different from the *filter* beside it (`useExerciseFilter`), which is local
state and clears on navigate-away by design: a sort is a standing preference, a filter is not.
Sorting by est. 1RM normalizes to lb before ranking (raw `est1rm` arrives in each set's own unit, so
a mixed-unit history would compare 100 kg against 200 lb numerically) and groups bodyweight lifts
last instead of letting them all tie at 0.

One behaviour worth knowing: "Most recent" orders by the PR's **session** `startedAt`, so several
PRs set in the same workout tie exactly and fall through to a name tiebreak. That matches how the
row itself is dated and keeps the order deterministic; it is not a bug.

Also fixed here: hovering the weekly volume chart blanked the entire page for anyone whose persisted
UI state predated the 2026-08-07 metric switcher. Full post-mortem in
`docs/incidents/2026-08-08-trends-hover-blank-page.md` — the general fix (`HYDRATE` now underlays
`PERSON_DEFAULTS`) matters more than the chart fix, because without it every future field added to
`PERSON_DEFAULTS` carries the same latent crash for existing users.

Backend `mvn verify` (203 tests), frontend Vitest (641 tests), and Playwright e2e (74 specs) green.

## 2026-08-09 — Design system pass

The frontend was ~95% inline `style={{}}` objects with a colour-only token layer. Type, space,
shadow and motion were hardcoded at every call site, which is how 17 font sizes, 13 border radii,
8 one-off shadows and ~40 padding pairs accumulated — and `fontWeight: 700` appeared 132 times
against `400` three times, so nothing on screen had emphasis because everything did.

More consequentially, **inline styles cannot express `:hover`, `:active` or `:focus-visible`**, so
the app had no transitions, no press feedback, and no keyboard focus indicator anywhere. That was
an architectural dead end, not an oversight. This pass adds the missing token families plus a CSS
component layer (`.btn-*`, `.card`, `.input`, `.seg`, `.icon-btn`) and a small set of React
primitives, and migrates everything except the admin portal and the Recharts internals.

Five measured contrast failures fixed: `--color-muted` (4.42:1), `--color-faint` (2.07:1, and it
was carrying empty-state body copy), and dark-mode `--color-success`/`--color-danger`, which were
never re-derived for the dark theme and sat at ~3.3:1. The accent split into three tokens because
`#d4673e` is 3.44:1 as small text — the hero "Log set" CTA keeps the brand orange only because it
is large enough to qualify as AA Large. Full reasoning in `docs/architecture/design-system.md`.

**Decision worth recording: not every glyph became an icon.** Emoji did (they ignore the theme and
the accent colour, and render as different art per OS), but the `+` in "+ Add person", the
stepper's `+`/`−`, the keypad's `⌫` and the back arrow stayed as text — they render identically
everywhere, inherit colour and weight, and were never the problem. They are also part of those
controls' accessible names, which ~30 e2e assertions select by. Similarly, dimming the unit in
`135 lb × 8` was tried and reverted: it requires splitting the string into spans, and RTL's
`getByText` concatenates only direct text-node children, so ~20 assertions covering offline set
handling and PR-badge correctness would have broken for a subtle typographic gain.

**Toasts are neutral, not green.** The saturated success green was the one hue in the palette with
nothing else to talk to. A confirmation doesn't need colour to carry its meaning; errors do, so
they keep a hue — with their own bg/text pair, because dark-mode `--color-danger` is a light salmon
tuned to be read *as text* on a dark ground and white on it is only 2.95:1.

## Update — 2026-08-10: routines may repeat an exercise; modals stop closing on a stray tap; the 45 lb default retired

Four unrelated papercuts, batched because they were reported together.

**A routine may list the same exercise more than once.** Routines are meant to walk you through a
whole workout, and plenty of workouts cycle back — bench, row, bench. That was unbuildable, and the
reason was a single predicate in `RoutineFormModal.jsx` (`unselected`) that filtered an exercise out
of the picker the moment it was added. Nothing else forbade it: `routine_exercises` has no unique
index on `(routine_id, exercise_id)`, `RoutineService#attachExercises` numbers `sort_order` straight
from list position with no dedupe, and the in-workout stepper (`routineIndex`,
`JUMP_TO_ROUTINE_INDEX`, the pill strip's `key`) was already index-based throughout.

Decision worth recording: **the builder's contents are now a list of occurrences
(`{ key, exerciseId }`), not a set of exercise ids.** Remove, reorder and React keys each have to
address one *position* — keying on the exercise id made "remove" delete every copy at once. The
backend was left alone, but now has a test asserting `[1, 1, 2]` round-trips as three ordered rows,
so "there happens to be no unique index" is a guarantee rather than an accident someone tidies away
later.

**Modals never close on a backdrop tap.** The app is used one-handed on an iPad mid-set, where a
stray thumb on the scrim discarded a half-built routine or an unsaved note with no confirmation and
no undo. `Modal` now owns a sticky header carrying the title and an X, and one `onClose` prop drives
both that and Escape. Three things this settled:

- **Escape stays.** Backdrop and Escape were the same handler, so removing outside-click would have
  removed Escape with it — and `Modal` installs a focus trap, making Escape the only keyboard exit.
  Unlike a mis-tap, it is never accidental, and it is moot on the iPad where the problem lives.
- **The header had to be sticky.** The panel is `max-height: 80vh` with its own scrollbar and the
  routine builder is taller than that; an X that scrolls out of reach is what would make this feel
  like a trap rather than a safeguard.
- `PRCelebration` is deliberately **not** a `Modal` and keeps click-anywhere — it is a transient
  celebration, not a form, and eight e2e specs dismiss it that way.

Passing `title` also wires `aria-labelledby`; before this only `ConfirmDialog` labelled its dialog at
all. `OutboxModal`'s footer button became "Done" because the X's accessible name is "Close" and two
same-named controls in one dialog is a strict-mode violation.

**The 45 lb prefill is gone.** An exercise with no history now prefills *blank* (an em dash), not a
number. 45 was right only for a barbell and wrong for every machine, dumbbell and bodyweight lift — a
first-ever pull-up made you dial it down to 0 every time.

Decision: **blank is a display state, not a validation gate.** Tapping "Log set" with it untouched
logs 0, which is exactly right for a pull-up or plank, and 0 already means "bodyweight" everywhere
downstream (`comparableLb`, `prSort.isBodyweight`, the backend's `bodyweightOnly`). Requiring an
explicit entry was considered and rejected: it punishes the bodyweight case to protect a weighted one
where the em dash is already visibly not a number. A name-parsing "Barbell … → 45" heuristic was also
rejected — it leans on a naming convention custom exercises are under no obligation to follow.

Two consequences fell out of it:

- **Prefill now carries today's last set forward** when there is no prior session. Without that, a
  brand-new exercise re-seeded to blank before *every* set of its first workout — worse than the 45
  it replaced. It reads `displaySets`, not `sessionSets`, or it would work online and silently do
  nothing for a person's entire offline stretch; `parity-active-loop.spec.ts` asserts it across all
  four connectivity modes.
- **The keypad's first keypress replaces the value** instead of appending. Tapping a prefilled 135
  and typing 225 used to give you 135225, so every exact entry began by backspacing the prefill out.

**The routine strip's scrollbar is thick and always visible.** Worth recording the trap: setting
`scrollbar-width` **disables** `::-webkit-scrollbar` in Chrome, which silently reverted the whole rule
to the platform default — and the first attempt asked for 10px, *thinner* than Chrome's 15px default.
The standard properties now live in an `@supports not selector(::-webkit-scrollbar)` block for
engines that lack the pseudo-elements. Styling it at all also switches iOS/iPadOS Safari from an
overlay scrollbar to a persistent one, which is the actual fix: an overlay bar is invisible until you
already know to swipe.

## Update — 2026-08-10 (later the same day): the custom on-screen keypad is gone

Superseded the "keypad's first keypress replaces the value" bullet above. Tapping the weight or
reps value opened `NumericKeypad`, a bespoke modal number pad — including on desktop, where
clicking into a field and having an on-screen keypad slide up is not how any other input on the
web behaves. It existed for exactly one reason, and that reason didn't actually require it.

**The reason:** the field opens pre-seeded with a carried-forward value (see the prefill section
above), and a plain `<input>` puts the caret at the *end* of existing text, so typing a
replacement appends instead of replacing it — tap a prefilled 135, type 225, get 135225.
`NumericKeypad` solved this with a manual "fresh buffer" flag: the first keypress replaced the
buffer outright, every keypress after that behaved normally.

**The fix that made the keypad unnecessary:** `WeightRepsStepper`'s value is now a real
`input[inputMode=decimal]` that calls `.select()` on focus. Selecting the existing text means the
first keystroke replaces it automatically — the same "replace, don't append" behaviour, supplied
by the platform instead of hand-rolled. Mobile still gets a numeric keyboard (the OS's own, not a
bespoke one); desktop gets an ordinary text field with its text highlighted, no overlay.

The input commits on blur/Enter rather than on every keystroke, which is a smaller version of the
same problem: a plain controlled input re-renders with the *parsed* value on every change, which
strips a trailing "." the instant it's typed and makes a decimal impossible to enter digit by
digit. `WeightRepsStepper` buffers the in-progress text in local state while focused and only
calls back to the parent on blur — mirroring the old keypad's explicit "Done", minus the modal.

Swept up in the same change: `EditSetModal` used the same stepper component for its weight/reps
rows but never wired up the tap-to-edit affordance at all, so correcting a set there meant mashing
`+`/`-` one click per unit with no way to type an exact number. It gets the same input for free,
since both screens share the one component.

`IconBackspace` (`icons.jsx`) and the whole `NumericKeypad.jsx`/`.test.jsx` pair are deleted
outright rather than left unused — the icon was already dead code before this (the keypad's
backspace key was the literal glyph `⌫`, not this icon), and nothing else ever referenced it.

## Update — 2026-08-13: the weight/reps draft is stamped with the exercise it belongs to

Two bugs, one cause. The draft (`weightDraft`/`repsDraft`) is **per-person** state living in
`AppStateContext` — mounted above the router — describing a **per-exercise** value the person may
also have typed by hand. It carried no record of any of that, so nothing could tell a stale
suggestion apart from what someone had just entered.

**Switching exercises painted the previous exercise's numbers** until the new exercise's summary
resolved: one frame when cached, a full round trip when not, the whole `retry: 2` window under
lie-fi. Both navigation paths hit it — the picker unmounts `ExerciseDetail` (`LogTab` renders it
under `selectedExercise &&`) and the routine strip swaps the prop without unmounting, but the draft
outlives both. `key={exercise.id}` fixes neither and would break the routine path's index-based
stepping.

**A late re-seed could overwrite a weight the person had typed**, and the set was then logged at the
prefill. The effect re-fired on any change to `summary` identity or `displaySets.length` — including
the window-focus refetch that `summaryQuery`'s `staleTime: 0` guarantees, which mid-workout on an
iPad is routine rather than exceptional. Known since 2026-08-08 and worked around in the e2e helpers
instead of fixed; full post-mortem in
`docs/incidents/2026-08-12-prefill-overwrites-typed-weight.md`.

Decision: **the draft carries a stamp** — `draftExerciseId`, `draftSetCount`, `draftSource`
(`'prefill' | 'user'`) — and a single `SET_DRAFT` writes it together with both numbers. There is
deliberately no way to set weight without reps: a partial write would stamp the new exercise while
the other field still held the old one's value, which is the first bug one field at a time.

What gets painted is now **derived during render**, not written back by an effect. An effect runs
after paint at best and not at all until the summary lands, which is precisely how the stale value
showed through; it remains only to *record* the seed. Re-seeding over `source: 'user'` requires
either an exercise change or a set actually being **added** — `displaySets.length > draftSetCount`,
strictly greater. `!==` was the obvious form and is wrong: the count is transiently 0 while
`sessionSets` reloads after a remount, so `!==` reads a return-from-the-picker as "a set was logged"
and destroys the typed value. That was caught by walking the remount path during design, and now has
its own test.

**Reps gains a blank state**, matching weight. During the window before an exercise's history loads,
both fields show the em dash rather than a number belonging to something else; `repsValue` (`?? 8`)
is what actually gets logged, mirroring `weightValue` (`?? 0`). Considered and rejected: keeping reps
on its 8 default through that window — 8 is less obviously wrong than another exercise's rep count,
which is exactly what makes it worse to show.

Also rejected: sourcing the prefill from the warmed `history` cache to close the blank window
entirely. It would usually put the right number on screen instantly, but it widens the
`summaryQuery.isPaused || isError → derivedSummary` divergence on the resilience register beyond what
that entry was reasoned about, for a cosmetic gain. An honest blank is the smaller claim.

## Update — 2026-08-15: exercises can be measured in time, and the library says which (V46–V50)

The library shipped `Plank (sec)` and `Side Plank (sec)` because a set could only be weight × reps,
so seconds were typed into the Reps field and the unit lived in the *name*. Nothing downstream knew,
so a 60-second plank was ranked, exported and charted as "60 reps at 0 lb".

**An exercise is now measured either in reps or in time, and the screen tells you which.** That is
the whole idea; the log screen keeps its two steppers, its one primary button and its set list, and
only the second stepper's meaning changes.

**One entry per movement, with its natural measure.** Plank, Wall Sit, Dead Hang and Jump Rope are
time; Burpee, Mountain Climber and Air Squat are reps. Considered and rejected: shipping `Burpee`
*and* `Burpee (Time)` for the ~9 movements that genuinely go both ways. Two picker rows whose
difference the app cannot explain is friction at exactly the wrong moment — mid-workout, choosing.
Those are served by "+ Add your own exercise" instead, which gained a Reps/Time toggle. Two rules
decided every seeded row: things you **count** are reps, things you **sustain** are time; and a hold
is a different *movement*, not a mode (`Glute Bridge` / `Glute Bridge Hold` is a legitimate pair,
`Plank` / `Plank (Time)` is not).

**A weight vest needed no new field.** `weight` already means added load with `0` = bodyweight, the
convention `comparableLb` / `bodyweightOnly` / `prSort.isBodyweight` already run on.

**`reps = 0` on a hold, rather than a nullable column.** Also rejected: nullable `reps` with an XOR
constraint. It is more self-describing and it costs `int` → `Integer` across 69 call sites, NPE risk
at every `weight × reps`, seven DTOs and a rewrite of every existing plank row — to encode something
that is not even true. A hold genuinely has zero repetitions, so volume and `totalReps` stay correct
for free. The price is that `reps == 0` cannot be the "is this a hold" marker (it is also a legal
failed set); `tracking_type` is.

**Ranked on seconds alone, with load as a separate record.** A 60s bodyweight plank ties a 60s 45-lb
plank. Rejected: a load-adjusted hold score — it needs the person's bodyweight, which the app does
not store, and inventing one produces a number larger than anything they actually did, the same trap
`bestEst1rm` documents. "Heaviest load held" sits beside "Longest hold" the way `heaviestWeight` sits
beside `bestEst1rm`.

**The hold timer is part of the feature, not a follow-up.** Mid-plank you cannot type and cannot
watch a clock, so manual entry alone would have made the honest answer to "how long can you hold it?"
be *go get your watch*, in an app whose purpose is being usable during a workout. It reuses
`UIContext`'s per-person ticker rather than adding a second mechanism, and **Stop fills the field
without logging** — the primary button keeps meaning the same thing on every exercise.

**Both timers moved to wall-clock time** (`startedAt`/`endsAt`) in the same change. Counting interval
fires under-reports on the device this app is built for: iOS suspends timer callbacks when the screen
locks, which mid-hold is the normal case. The ticker also samples faster than it displays (200ms for
a 1s readout) because a 1s cadence is set at provider mount and left `0:00` on screen for up to two
seconds after the tap — long enough to read as "it didn't start".

**What was deliberately not reserved for: distance and pace.** V6 reserved `tracking_type = 'cardio'`
for exactly that, stating it existed so the addition "won't require a schema rework later". It went
unused for 45 migrations and was the wrong shape when the time came — V46 rewrote the constraint and
V47 added a column regardless. The reservation saved nothing. What matters is that the extension path
stays additive, and it does.

## Update — 2026-08-16: only the chrome that is doing work stays on screen

The design system pass made the Huddle lockup, the person bar and the tab bar travel together as
one sticky unit. It was fixing something real — before it, a single-person household scrolling a
sets list lost the tab bar off the top of the screen, because the person bar was the only one of
the three that ever stuck and it only stuck at two or more people. But it fixed that by making all
three stick for everyone, which spends **218px portrait / 178px landscape** permanently. An iPhone
held sideways mid-set has a ~390px viewport; that was ~46% of the screen given over to navigation
in the one posture where screen space is scarcest.

**Decision worth recording: stickiness is per-bar and depends on household size.** The tab bar
always sticks — it is navigation rather than context, and losing it was the original complaint. The
person bar sticks only at two or more people, where it is a switcher; with one person it is a
single always-active pill showing you your own name, which is a label, and labels can scroll away.
The Huddle lockup never sticks: it is branding, and the account menu it carries is not something
you reach for between sets. Both cases land near 145px.

**The person bar moves between two tree positions rather than toggling a CSS class**, which is the
part worth not undoing. It keeps the sticky region a contiguous *suffix* of the chrome in both
cases, so it stays one sticky box at `top: 0`. The alternative — a stack of sticky siblings — needs
each one's `top` to equal the summed height of the bars above it, and that number is not knowable
in CSS: it changes with orientation (the landscape rules re-pad all three bars), with the logo, and
with the safe-area insets. It would have meant a ResizeObserver feeding a custom property, to buy
nothing. The cost of the chosen approach is that crossing 1↔2 people remounts `PersonPillBar`,
which is free today because its only local state is `showAddPerson` and `AddPersonModal` closes
itself.

**What this cost, and the general lesson: moving an element out of a sticky box moves it out of a
stacking context.** The account dropdown hangs out of the header and down across the chrome. While
the header lived *inside* `.app-chrome` the menu was a child of that context and painted over its
siblings for free; outside it, the menu and the chrome are siblings both at `z-index: 10`, ties
resolve by DOM order, and the chrome — later in the DOM — won the hit test and silently swallowed
every click. Nothing was visually wrong; the menu rendered perfectly and simply could not be
clicked.

The header cannot just be given a higher z-index than the chrome, because it has to paint *below*
it while scrolling past. So the dropdown gets its own layer instead, and the two z-indexes that now
constrain each other are the only tokenised ones (`--z-app-chrome`, `--z-header-menu`) — the app's
other overlays (rest timer, toast, celebration, modal, SW updater) never overlap one another and
stay as local values. Tokenising all eight would imply an ordering that does not exist.

That regression was caught only as **seven unrelated specs** failing on `person-pill-bar …
intercepts pointer events`, which is a slow and confusing way to learn it. `sticky-chrome.spec.ts`
now asserts the menu is clickable over the chrome directly.

## Update — 2026-08-17: every Trends chart explains its own datapoints

Trends grew a lot on 2026-08-07 and got trimmed on 2026-08-08, but neither pass told you what a
mark on a chart actually *is* — and on the exercise line chart that is genuinely ambiguous. The
question that prompted this: "there's a dot for each session, not each day, right? and each dot is
the best set for that session?" The first half is yes. The second half is **yes for three of the
five metrics and no for two**, and nothing on screen said so.

`Est. 1RM`, `Top weight` and `Best set` each plot one set — and *not the same set*, since a heavy
single tops the bar while a lighter set for more reps wins on Epley. `Volume` and `Reps` plot
session **totals**. Reading `Volume` as "my best set that day" is a plausible, silent misreading of
your own training history, and the chart offered no way to notice.

**Decision: a tappable `?` on each chart header, not a hover tooltip and not an "about Trends"
page.** Tap, because hover does not exist on the iPad this app is used on and iOS leaves a
hover-opened panel stuck after a tap. Per-chart, because the answer changes with the metric
switcher and a static page would drift from it.

**The copy rides on the metric spec** (`dotMeaning` on `EXERCISE_METRICS`, `barMeaning` on
`WEEKLY_METRICS`) rather than living in a parallel table keyed by metric name. That is the
2026-08-08 hover-blank-page lesson one indirection along: anything keyed by metric must reach the
screen through `metricSpec`/`weeklyMetricSpec` so an unrecognized value falls back instead of
throwing — and it means a new metric cannot ship without its own sentence.

**Two things this cost, both worth recording.**

**The PR line was wrong, and metric-independence is what hid it.** `isPr` deliberately tracks one
measure whatever metric is plotted, so the sentence about green dots is identical on all five — and
it read "a new best estimated 1RM". But PR marking runs through `StatsService#comparableValue`,
which is a **rep count** at weight 0 and **seconds** for a hold. The line was therefore inaccurate
for pull-ups and planks on *every* metric, not just the rep-based ones. It now names all three
cases, and says the thing the reader actually needed: a green dot is not always the highest point
on the chart in front of you. The stale comment in `ExerciseTrendChart.jsx` that the copy inherited
the error from is corrected too — that comment is how the mistake propagated, and it would have
been used to "correct" the new copy back.

**A popover anchored to a control cannot be positioned by CSS alone when its header wraps.**
`WeeklyMetricChart`'s header wraps at phone width, moving its `?` from the card's right edge into
the middle of a row; a 300px panel hung off that trigger's right edge opened ~45px off the left of
a 390px screen with the first characters of every line clipped. The wrap point varies with
viewport, orientation and the metric's label, so no static rule gets it right — `ChartHelp`
measures the mounted panel and nudges it back on screen. jsdom computes no layout, so this is
invisible to every unit test; a bounding-box assertion in `trends.spec.ts` is the only guard, and
it exists because the clipped panel showed up in a screenshot rather than in a test.

## Update — 2026-08-19: the rest timer and the session banner become one bottom bar

Two pieces of chrome were each in the wrong place, and they turned out to be the same piece of
chrome.

The rest timer was a `position: fixed` pill at `bottom: 32`, centred, that hovered over whatever
happened to be at the bottom of the scroll — including the full-width `Log set` button on a short
viewport. That had already been worked around once rather than fixed: `Next exercise` was moved to
the *top* of the Log tab specifically so the floating bar could not cover it. Meanwhile the
"Session in progress" card mounted **in flow at the top of the tab** the instant a set was logged,
costing ~66px that pushed the primary button down out from under the thumb that had just pressed
it. #181 deferred that deliberately and recorded the agreed fix as fixed bottom chrome "that will
later also host the rest timer". This is that follow-up.

**This supersedes part of the 2026-08-16 stacking entry above.** That entry said the app's other
overlays — "rest timer, toast, celebration, modal, SW updater" — never overlap one another and so
stay as local z-index values, and that tokenising them "would imply an ordering that does not
exist". The rest-timer overlay is now gone, and the bar that replaced it *does* have a hard
ordering constraint: the toast and the service-worker updater both have to paint above it, and a
bottom sheet's scrim has to cover `End workout` while the sheet is open. So there are now three
tokenised layers, not two (`--z-bottom-bar`). The reasoning in that entry was right; the premise
it rested on stopped being true.

Two live defects were retired on the way, both of which the old placement guaranteed rather than
risked. The toast sat at `bottom: 32` *at the same coordinates* as the rest timer and at a higher
z-index, so every set-saved toast blanked the countdown for its full 3.2s — and z-index could
never have fixed that, because the toast genuinely does belong on top; the fix is positional, and
both the toast and the SW updater now offset by `--bottom-bar-height`. And the rest timer was the
only `position: fixed` element in the app with no `env(safe-area-inset-bottom)`, so in the
installed PWA it sat under the home indicator.

**The timer had to change shape, not just move.** It now counts **up** toward a snapshotted target
instead of down to zero. A full ring is a stable "you're ready" state that holds indefinitely,
where a drained one at zero is empty — visually identical to "not resting" — and self-destructing
at zero destroyed the **overrun** entirely, collapsing "went at 0:90" and "sat there for five
minutes" into the same blank. `workout_sets.rest_seconds` has always recorded that difference; now
the readout does too, as a red negative term past target. `+30s` and `Skip` were dropped: `+30s`
negotiates with a deadline that has no authority over anyone, and `Skip` duplicates what logging
the next set already does.

**The ring on every person's pill is the point, not a flourish.** The device sits in front of
whoever is lifting, so before this the only person who could see a rest timer was the one who
didn't need to look it up — while "is anyone else ready to go?" is the actual question during a
traded-off household session. The pill's existing green live-session dot **stays**: someone
mid-*set* has an open session and no ring, rest is transient where a session is an hour, and a
person with their rest timer switched off never gets a ring at all. Neither signal subsumes the
other. The ring is therefore accent in every state and **never green** — a green ring settling 8px
from a green dot reads as one escalating state rather than two independent facts.

**Two things went wrong here that are worth keeping.**

The first was a test that guarded nothing. The reserved-space spec asserted that `Log set` clears
the bar, and it passed with the reserved padding deleted — `Log set` sits *mid*-page, so scrolling
to the bottom moves it off the **top**, not under the bar. Rewritten to measure `.tab-panel`'s
bottom edge against the bar's top on a page long enough to scroll, it fails by 13–29px under that
mutation. A stronger assertion was then tried and **removed**, because it failed against *correct*
code: a fixed bottom bar necessarily overlaps mid-document content at some scroll position. What
reserved padding can promise is that the **end of the document** is reachable, and asserting more
than that encodes a claim no implementation could satisfy.

The second shipped. The rest-timer resume ran for the **active person only**, because
`AppStateContext` exposed only the active person's slice — so reloading with two people in the
household blanked the *other* person's ring, and it came back only if you clicked onto them, which
restored their timer as a side effect of them becoming active. The one person the ring was
guaranteed to fail for was the person it exists for. It was written into the plan as a "known gap,
matching the hold timer" and shipped on that basis, which was the wrong call: the hold timer is a
single-person concern, so inheriting its limitation made no sense for a household feature. The
comparison sounded principled and wasn't. `selectRestTimersByPerson` is now the one projection
that reads across `byPerson`, and `SET_REST_TIMER` takes a `personId` — because *starting* a timer
is always the active person, but *discarding an expired one on boot* runs for the whole household
at once and would otherwise have cleared the wrong person's. **A one-person household cannot
reproduce this class of bug**, which is why it got through; anything touching per-person state
needs a two-person test to mean anything.

## Update — 2026-08-20: adding an exercise you already have opens it instead of duplicating

The redesign's whole premise is **one entry per movement** — that is why fork-on-write was removed,
why the picker is search-first, and why `V50` retired the `(sec)` naming hack rather than leave two
Planks in one picker. Nothing enforced it at the point where duplicates are actually created. The
Add modal did no name check, `ExerciseService.add` deduped only on `idempotencyKey`, and the schema
has no unique index on the name. Typing a name you already had silently made a second row,
indistinguishable from the first everywhere the app renders a bare name: the picker chip, History,
PRs, Trends, the routine strip.

**Resolved while you type, not after you commit.** Same name *and* same measure → the primary
button becomes `Open <name>` and nothing is created. Same name, different measure → it saves as
`Plank (Time)`, previewed in the modal before you tap. An exercise you already have is not an
error — it is the thing you were reaching for — so blocking the save and making you rename your way
out of it was rejected. So was a silent redirect: it is the same outcome with the explanation
removed.

**Only the new exercise gets the suffix; the existing one is never renamed.** It already has sets
and PRs against it, and rename is an online-only (Tier 3) write, so a rename here would be a
Tier-3 dependency inside a flow that must work offline. `V50` made the same call for the same
reason — it dropped the `(sec)` suffix *only where the cleaned name was free*.

**The server applies the same rule, and deliberately as a 200, not a 409.** `ExerciseService.add`
now resolves `clientKey → validate trackingType → (visible-to-account, name, trackingType) →
insert`, returning the existing row on a match. That backstops what the client's cache cannot see:
two devices creating the same exercise offline, or a create dispatched against a stale catalog. A
409 was the obvious shape and is the wrong one — a definitive 4xx is the only thing that ends a
durable write's retries, so a rejected create is discarded *for good*, along with every set already
queued behind it against a temp exercise id that would then never resolve. A cosmetic duplicate is
recoverable; a silently destroyed workout is not. For the same reason there is still no unique
index on the name.

**Known gap, accepted:** the server does not apply the `(Time)`/`(Reps)` suffix, so two devices
creating the same name offline with *different* measures still converge to two rows sharing a name.
It needs a genuine cross-device offline race, it is no worse than the old behaviour, and the
alternative — the server renaming what the client asked for — is worse than the gap.

### Three bugs came out of this, and two of them were mine

The first was pre-existing and had shipped ten PRs earlier: **creating an exercise had stopped
opening its detail screen, online only.** `AddEditExerciseModal` has handed `onSaved` an optimistic
temp row since #95, but `LogTab.handleExerciseCreated` still awaited an invalidation of the two keys
`insertOptimisticExercise` had just written that row into — so the row was evicted milliseconds
before `selectExercise` named it. Invisible in all three degraded modes (a paused query's
invalidation resolves immediately; a lie-fi refetch keeps its data), and the flow had **no online
coverage at all**. Full post-mortem in
`docs/incidents/2026-08-19-exercise-create-navigation-lost-online.md`.

The second was introduced by the fix for the first. Reaching the screen sooner means the temp→real
swap now happens *while someone is using it*, and `CREATE_EXERCISE`'s `onSettled` only invalidated —
leaving a full round trip where neither id was in the cache, `selectedExercise` was `null`, and
`ExerciseDetail` unmounted back to the picker. It ate the first tap on a new timed exercise's Time
field. It now reconciles from the response first, like `LOG_SET` already did. **It was nearly
written off as parallel-run flakiness**: the spec failed in the full suite and passed in isolation.
What settled it was a control run of the same specs on stashed `main` — 32/32 green.

The third was found by asking, after the work looked finished, what could still break offline —
and it is the one worth remembering. `setQueryData` calls `queryCache.build()`, so an optimistic
write to a key with **no** entry *creates* it. A create replayed from the outbox has no component
behind it and the cache it was queued against may be gone (cleared on an auth change, or dropped by
the 24h `maxAge`/`buster` the outbox deliberately does not share), so the reconciliation could leave
a catalog whose only member was that one exercise, stamped as freshly fetched. Online the following
invalidation repairs it in a round trip; with no observer to refetch, or offline before it lands, it
stands as the person's entire library. **An optimistic write may patch a query entry; it must never
build one.**

Three smaller things fell out of the same audit: opening an existing exercise had to write the
favorite optimistically (`FAVORITE` has no `onMutate`, so otherwise "I added it and it isn't in my
list" was true offline and false online — a connectivity-shaped difference in a flow that must not
have one); the `(Time)` suffix had to stop short of `NVARCHAR(200)`, because an over-long name is a
500 and a 5xx retries forever, head-of-line-blocking the one serial outbox scope; and `Open <name>`
had to be length-bounded so a 200-character name could not turn the primary button into a
paragraph.

**The guard that matters is `parity-exercise-create.spec.ts`**, which runs the create flow across
all four connectivity modes. Its first version passed against the reintroduced bug — the app
recovers on its own once the create syncs, so every auto-retrying matcher simply waited it out. It
now samples per animation frame and asserts the picker was never painted after the dialog closed;
restoring the await fails `[online]` on 8 painted frames and `[lie-fi]` on 182, while both offline
modes correctly pass. That asymmetry is the point: the fix made online match what degraded already
did, without disturbing degraded.

## Update — 2026-09-04: the picker is bounded, and routines get an order the person chooses

This redesign's founding move was to make the catalog **searched, not dumped**. That fixed the
catalog; it left the person's *own* list unbounded, and three years of use is the case it was never
sized for. All three lists on the picker had grown the same defect — an ordering uncorrelated with
what you are about to do, and no bound at all:

| Section | Ordering before | Bound before |
|---|---|---|
| Start a routine | `created_at ASC` — **oldest first** | none (quota: 100/person) |
| Favorites | alphabetical | none |
| Other Previously Logged | alphabetical | none — grows monotonically, forever |

The picker list is `favorited ∪ noted ∪ tagged ∪ has-custom-field ∪ ever-logged-a-set`, so it never
forgets. Log one thing once and it sits there permanently, and the routine you built first — most
likely the one you abandoned — sat at the top of the quick-start block while your current program
sat at the bottom.

### Recency ranking was the obvious fix, and it was rejected

The first proposal was to rank by last-logged. The objection that killed it is the one worth
recording: **a picker list is read two ways, and they want opposite orderings.**

- **Recognition** — "I know what's next, get me there." A small set. Recency works, and instability
  doesn't hurt, because you are spotting rather than reading.
- **Retrieval** — "where is Bulgarian Split Squat?" Needs a **position that is the same every
  visit**. A list that re-sorts itself between visits cannot be learned; alphabetical-but-long
  beats correctly-ranked-but-moving.

"Other Previously Logged" is overwhelmingly read the second way, which makes it the list *least*
able to tolerate reordering. So the ordering is untouched and **bounding is the only lever
applied** — it shortens a list without moving anything in it. `PersonExerciseDto` gained no
`lastLoggedAt`/`logCount`; adding them would also have been an axis-D hazard, since a persisted
`personExercises` cache written by an older build would order wrongly until a refetch, and that key
is deliberately excluded from `refreshAfterRestore`.

### Bounded by rows, not by items

Chips are variable-width, so a fixed item cap shows a wildly different amount of the list depending
on how long someone's exercise names are — all-"Dip"-and-"Row" versus all-"Bulgarian Split Squat".
The cap is therefore **nine rows** (`--picker-chip-rows`), which also makes it responsive for free:
a wider screen fits more chips per row and shows more items in the same nine rows.

Three things make that arithmetic hold, and each is load-bearing:

1. **The clip is pure CSS.** `.picker-chip-wrap--clipped` caps the height, so the very first paint
   is correct at any viewport width. Measuring first and rendering second would cost a wrong-height
   frame on the app's most-used screen.
2. **`.picker-chip` pins its own height and never wraps.** Every row is then exactly
   `--picker-chip-h`, which is what lets a `calc()` land on a row boundary. A long name truncates
   with an ellipsis and keeps its full `aria-label`.
3. **The overflow is `inert`.** A clipped-but-present chip is still focusable, still in the
   accessibility tree, and **still passes Playwright's `toBeVisible()`** — so "hidden" would have
   been true only to a sighted mouse user. Dropping it from the DOM instead is an oscillation: the
   container shrinks below its cap, the observer re-fires, no overflow is reported, the list comes
   back.

### The disclosure went to the bottom, on review

It shipped for review beside the section heading and that was wrong: there it read as decoration on
a label, and it sat nowhere near the place the list actually stops. It now sits **below** its list
with a chevron that flips on expand (`Show all 40 favorites ⌄` / `Collapse favorites ⌃`).

The chevron carries more weight here than it would elsewhere, because the clip lands exactly on a
row boundary — a truncated list looks *deliberately complete*, with no half-row peeking out to
suggest otherwise. Each label names its own noun, because up to three are on screen at once and
Playwright matches accessible names by substring.

### Routines get an explicit order (V61/V62)

Rather than derive an order, the person sets one: drag-and-drop on the Routines tab, behind a
`Reorder routines` mode. A mode rather than always-visible handles for two reasons that both matter
— a row already carries Copy to… / Edit / Delete / Start routine, and routine CRUD is Tier-3, so a
mode gives exactly **one** control to `OfflineDisabledWrap` instead of a handle per row. The gate is
on opening the mode, never on `Done`: refusing after someone has arranged a dozen routines would
throw the arrangement away.

V62 backfills `sort_order` from `created_at`, so every existing household saw exactly the order it
saw before, and nothing moved until someone chose to move it.

### Two things the tests taught, both about vacuity

**The `id` tiebreak hides a broken `sort_order`.** `ORDER BY sortOrder, id` means that while a list
is still in creation order, ids ascend in the same direction as positions — so the first drafts of
the ordering tests passed against a column stuck at 0. The only case that discriminates is creating
*after* a reorder. Verified by breaking `nextSortOrder` and watching the strengthened assertions
fail where the originals had not.

**A dnd-kit drag eats the next click, and that is not a bug.** After the drag test's `Done` click
silently did nothing, the first read was a real UX defect — drag, then tap, nothing happens.
Reading dnd-kit's source instead: `handleStart` adds a document-level capture-phase `click` →
`stopPropagation` and `detach()` removes it on a **50ms** timer, so the drag's own synthetic click
can't register as a tap. A person cannot drop and reach another control in 50ms; Playwright can.
The fix belonged in the test, not the app — and the general lesson is to read the dependency before
concluding the app is wrong.

### Deferred, deliberately

**Tag filtering on the picker** is the strongest next lever and is *already built*:
`person_exercise_tags` exists, every `PersonExerciseDto` already carries `tags`, and
`ExerciseFilterBar` + `useExerciseFilter` + `useExerciseTagMap` are shipped on History and PRs.
Tapping "Pull" would narrow 87 exercises to 12 **without moving anything**. The catch is that tags
are opt-in and tagging is buried in the Customize screen, so it does nothing for someone who has
never tagged — which is why it is a separate change with its own discovery problem to solve.

Also found while sizing this and left alone: `searchExercises` explicitly never caps its result
count (a one-letter query renders every match as a full row) and ignores the person's own usage;
`GET /api/people/{id}/history` returns every session with every set as a bare array, unbounded for
Plus; and nothing in the app is paginated on either side.

## Update — 2026-09-20: Trends' two weekly bar charts become one, and the fourth pill forces the layout

Trends carried two bar charts stacked on top of each other that differed only in which column of a
single `overview.weeks` row they plotted. `WeeklyFrequencyChart` drew `workoutCount`;
`WeeklyMetricChart` drew `totalVolumeLb` / `totalSets` / `totalReps` behind a switcher. Same card,
same height, same accent bar, same Monday buckets, same already-fetched response.

**Decision: workouts becomes the fourth option on the existing switcher, and the default.** The
split was never decided — the frequency chart predates the switcher (the 2026-08-07 entry above),
which folded three charts into one "to keep the screen short on a phone" and left the fourth
standing because it was already on screen. That argument applies to workouts exactly as it did to
the other three. It is the default because it is what the tab opened on before, and "did I show up"
is the question this household opens Trends for. A persisted `volume`/`sets`/`reps` still resolves
through `HYDRATE`'s `PERSON_DEFAULTS` underlay, so nobody loses a setting — the same mechanism the
2026-08-08 entry added for a different reason, doing its job a second time.

**This walks back part of the 2026-08-17 entry above, and deliberately.** That entry recorded "a
popover anchored to a control cannot be positioned by CSS alone when its header wraps", citing
`WeeklyMetricChart`'s wrapping header as the motivating case. That header no longer wraps: the
fourth pill pushed the toggle-plus-`?` pair to ~334px against a 303px row at 375px, so the switcher
moved to its own full-width row with `fill`, and every Trends `?` now sits at its card's right
edge. `ChartHelp`'s measure-and-nudge effect **stays** — it is the general guard and the next
wrapping header re-arms it — but its live trigger on this screen is gone. The observation in that
entry was correct; only its example expired.

**The layout bug is the part worth keeping.** `.seg` is `inline-flex` with `flex-shrink: 0`,
`white-space: nowrap` items, so a control that stops fitting does not wrap or compress — it
overflows, and the `?` ended up outside the card's right border with the page gaining a horizontal
scrollbar at 375px and 320px. `SegmentedToggle`'s own header had already written down the fix
("use `fill` once there are more than ~3 options"), and the five-pill exercise switcher directly
beneath it had been applying it since 2026-08-07. It was missed because **the guidance lived in the
component being reused, not in the call site being edited** — worth remembering the next time a
shared primitive grows an option.

And the e2e test written alongside the merge did not catch it: it asserted the group stayed inside
the **390px viewport**, which was true the whole time. The box being violated was the card. A
geometry assertion has to name the container the element is supposed to be inside, and the viewport
is almost never that container. It now measures against the card's padding box at six widths from
320px up, and asserts the four pills share one line — `.seg-fill` is *allowed* to wrap (that is
what rescues the five-pill switcher), so a two-and-two split is a legitimate CSS outcome and has to
be asserted against rather than assumed away.

## Update — 2026-09-20: three records celebrate, decided on the device

The app recognised five record types on the PRs board and the Trends chart and celebrated exactly
one of them, marking History with a single undifferentiated star. Three records now celebrate —
**est. 1RM, top weight, session volume** — and the decision moved off the server.

**The celebration was a mode-dependent feature, and nothing said so.** It was raised from the
log-set response's `isPR`, which fired in one of four connectivity modes: lie-fi settles with
`data === undefined`, a paused mutation never settles, and a write replayed from the outbox after
a reload has no component observer to run `onSuccess` — so it never fired at all, even once the
set landed. A record set in a gym basement, which is the app's actual use case, was silently never
celebrated. Every existing celebration assertion in the suite ran `[online]`, so nothing caught it.
`utils/prDetection.js` now decides at dispatch from bests the client already holds: one code path,
no connectivity branch, and it *removed* one rather than adding it.

Three things make that safe rather than merely simpler, and all three are load-bearing:

- **Prior bests come from `exerciseSummary`, not `history`.** `getSummary` applies no Free-tier
  window (unlike `getPrList`), so a Free household is still never congratulated for beating a
  90-day best. Deriving them from the window-clamped `history` cache would have reintroduced
  exactly what `FreeTierHistoryWindowTest` exists to prevent.
- **The server's `isPR` stays on the wire and is deliberately unread.** Keeping both as a
  belt-and-braces pair would be two mechanisms answering one question, and they *would* disagree:
  the server compares against its own best at insert time, which for a queued write can be hours
  later.
- **The whole block is wrapped in `try/catch`.** It is decoration in front of a write that has not
  been dispatched yet, so any throw in it would take the set with it. Losing a rep because the
  confetti broke is the worst possible trade.

**Session volume is a crossing, not a flag.** "Have I already celebrated this session?" needs a
key, and the only natural one is the session id — which is `null` for a person's entire offline
stretch, so the guard would be dead in precisely the modes this exists for. Asking whether the
running total *crosses* the record with this set is inherently once-per-session and needs no key at
all. `bestSessionVolumeLb` excludes the current session for the same reason; include it and the
record chases itself, re-firing on every later set. Its sibling `heaviestWeightLb` deliberately
does **not** exclude it — a set PR beats everything before it, and earlier sets today are before it.

**Epley is capped at 12 reps.** Uncapped, `135 x 30` estimates to 270 lb and takes the record off a
genuine `225 x 3`. Clamped rather than excluded, so more reps never *lowers* your score; excluding
high-rep sets would create a cliff where 12 counts and 13 vanishes, leaving someone's hardest set
off the board. Not applied at weight 0, where the rep count *is* the record.

**This supersedes one line of the 2026-08-10 modal entry above.** `PRCelebration` is still
deliberately not a `Modal` and still dismisses on a tap anywhere — but it is no longer *transient*.
The 2800ms auto-dismiss meant a record set mid-conversation, which is the normal case around one
iPad, was simply missed. It now waits to be dismissed, which is why it gained the shared focus trap
and `role="dialog"`. Click-anywhere is what keeps the eight specs that dismiss it working, and a
`stopPropagation` added to the card during this change broke every one of them before being
reverted — that is the half of the original decision that must not be touched.

**Naming, twice.** Two records stacked as bare numbers do not say which is which, so the overlay
labels each. But the est.-1RM measure is a rep count at weight 0 and seconds for a hold, so
"Est. 1RM" is wrong for a pull-up and a plank — `est1rmLabelForSet` is the single derivation the
overlay and History's badge both read ("Most reps" / "Longest hold" / "Est. 1RM"). History had the
generic name for a while, which is how the same record could be "Longest hold" in the overlay and
"est. 1rm" on the row it produced.

**Colour is the second signal, never the only one.** Each type gets a warm tint from the mark's own
three hues, darkened until it passes AA. Measured mutual separation between the three text tones is
**1.05:1 – 1.43:1** — to a red-green colour-blind reader, or anyone glancing at a phone in a bright
gym, they are one colour. The icon and the accessible name carry the distinction; the acceptance
test is to view History in greyscale. Reaching for blue/green/purple would have separated them far
more cheaply and read as a different app bolted on, which is the same argument `index.css` already
makes about the toast's green.

**"One session" became the work behind the record.** A volume number alone is unreadable: nothing
distinguished a genuine heavy day from ten junk sets of an empty bar, which is exactly how a volume
record gets gamed. Showing the sets makes it self-policing, which is why that was preferred over
capping set counts or weighting by intensity — both would distort a number people also read on the
Trends chart.

**Two e2e findings worth keeping.** The new four-mode parity spec was verified non-vacuous by
restoring the old response-driven celebration: it fails in lie-fi, hard-offline and pinned-offline,
exactly as predicted. And removing the auto-dismiss exposed `intermittent-errors`' lie-fi reload
spec as passing for two accidents — the un-dismissed overlay was blocking the next click long
enough to clear the query persister's 1s throttle, and its bare `getByText` matched once *only
because* the restore was incomplete, in the spec whose whole point is that it is restored. A UI
timer was load-bearing for an unrelated spec's timing.

## Update — 2026-09-21: one record colour, one predicate, one fold

The entry above shipped three record types. They were correct individually and did not agree with
each other: five surfaces rendered a record, in two different colour families, under three
different rules, and one of them rendered nothing at all. This entry reverses two decisions
recorded above, and the point of each paragraph is why the original reasoning failed rather than
that it was superseded.

**Reversed: "colour is the second signal, never the only one" (the three warm tints).** The
reasoning above is sound and its measurement is real — the three text tones were 1.05:1–1.43:1
apart, i.e. one colour. What it did not measure is the **fill**, and `SetPillRow` tints the whole
pill with the fill. Measured now: `--color-pr-est1rm-bg` `#fbe9e0` against `--color-danger-bg`
`#fbe6e0` is **CIEDE2000 2.21**, below the ~2.3 just-noticeable-difference threshold. The volume
trio was the warning palette by the same measure, and in dark mode the top-weight fill was 4.05
from danger. So a personal record was being drawn in the colour the app uses for **errors** —
which is how it reached us: *"the records are coloured red and yellow, which look like bad
things."*

The entry above says the tints were "darkened until [each] passes AA". That is the trap worth
naming. AA is a contrast ratio against the ground; it says nothing about whether two colours look
alike. Three tints can each pass AA, be indistinguishable from one another, **and** collide with
the alert palette, all at once — which is exactly what happened. **Separation between two colours
needs a perceptual distance (CIEDE2000), not a contrast ratio.** `index.css`'s `--color-record-*`
block carries the derivation and the margins against both alert families, in both schemes.

There is now **one** record tint, and the glyph carries the type — which is what the paragraph
above already said was doing the work. A pure gold is not reachable in this palette, and it is
worth knowing why before "correcting" it toward one: `--color-warning-text` `#7a5c05` *is* a dark
gold, and every candidate at that hue landed inside 12 ΔE of it. Green is not available either,
and now marks no record anywhere: it carried "PR" on the Log screen and the trend chart while
History and the celebration used the warm palette — one idea, two colours, depending on the tab.

**Reversed: "three 'is this a PR' predicates coexist on purpose."** `.claude/rules/log-screen.md`
said not to unify them and named the visible consequence as intended: hitting your best three
times badged one row on History and pilled all three on Log. Shipped beside two more record types,
that stopped reading as a deliberate nuance and started reading as the app disagreeing with
itself. It was also wrong in a second way the rule never mentioned — the Log predicate only knew
**est. 1RM**, so a top-weight record went unmarked there while History marked it.
`formulas.js#isPrSet` is gone; every record mark now comes from one fold.

**The objection that kept that fold off the log screen had a cheap answer.** The rule's argument
was that it would "drag `history`'s whole-array walk onto the log screen's hot path". True, and
answered by an `exerciseId` filter — the log screen asks about one exercise. The same fold now
feeds History, the Log screen's set rows and "Session exercises" (which had no record marks at
all), with the **live session** folded in so a record set with no signal is badged immediately, by
one code path. Its entries come from caches that already merge queued writes, so this is not a
connectivity branch and needs no row on the resilience register.

**A latch whose safety argument had an expiry date.** `PERSON_DEFAULTS.volumePrCelebrated` carried
the comment *"a later session has to beat the ALL-TIME record, which is ≥ whatever was last
celebrated, so the guard can never suppress a genuine new record."* That holds only while records
go **up**. Delete or edit down the session that set one and the all-time record falls below the
latch, which then suppressed every genuine new record beneath the old high-water mark —
permanently, since it is persisted and nothing ever cleared it. Worth generalising: **a
monotonicity argument about user data needs the deletion case stated explicitly, or it is an
assumption wearing a proof.**

**The em dash said the wrong thing.** A row the selected measure cannot rank showed `—`, which
made "this exercise has no record" and "this exercise has no *top weight* record" look identical —
and only the second was true; a pull-up's record (its rep count) was sitting unused in `row.best`.
The row now falls back to that, in `--color-muted` so it cannot read as the selected measure. The
**sort** is deliberately untouched: `measureEntry` still returns null, so these rows still group
last. Showing a number must not let a pull-up outrank a genuinely light lift.

**Two testing notes worth keeping.** The new four-mode parity spec is guarded per caller, not
globally — dropping the live session from `ExerciseDetail` fails spec 1 while spec 2 stays green,
and vice versa for `LogTab`. A single break would have suggested both were covered. And that spec
does **not** exercise the null-session-id path despite running hard-offline: its setup logs a set
online, so a real session id exists before the mode is entered, and making the fold ignore an
id-less session changes nothing in any of its eight runs. **A spec can run in a degraded mode and
still never reach the branch that mode exists for** — check which branch your arrangement actually
lands on before reading a green run as coverage.

## Update — 2026-09-22: every record measure has one definition per side, pinned by shared cases

Three rule changes to session volume, and then the question of why the same record could be
computed differently in two places at all.

**Volume is measured in each exercise's own unit.** Weight × reps in pounds for a loaded lift;
**total reps** when every set is at weight 0; **total seconds** for a hold. Weight × reps was a
permanent 0 for pull-ups and planks, so the volume record could never fire for them — the 2026-09-20
entry called that "self-guarding", which was true and not what anyone wanted. The unit is decided
over the exercise's whole set list, never per session (a 40-rep day must not rank against a 3000 lb
day) and never per set (reps added to pounds). The accepted consequence: the first loaded pull-up
re-reads every earlier unloaded session as 0 lb. The PRs board ranks "Most volume" within a unit.

**An exercise's first workout never takes the volume record.** It is trivially the biggest, so
marking it said nothing. Set-level records still mark a first set.

**Every DTO carrying a volume carries its `volumeKind`**, so no client guesses a unit it didn't
compute. `ExerciseSummaryDto.bestSessionVolumeLb` survives only for bundles cached mid-deploy.

**Then: one definition per side, and a shared case file both suites run.** `sessionVolume.js` /
`SessionVolume.java` for volume; `formulas.js` (`epley`, `comparableValue`, `weightLb`, `toLb`) /
`EpleyCalculator` + `SetMeasures` + `UnitConverter` for the set measures. The files in
`shared/record-rules/` are the rule as data. The previous arrangement — each side's tests
"mirroring" the other's by hand — had missed a live disagreement: **Epley rounded x.x5 estimates
opposite ways on the two sides** (the server rounded `reps/30` to ten decimals first, the browser
used floats), so 187.5 × 7 celebrated 231.3 and showed 231.2 on the PRs board. 37 of 3,122
combinations at 2.5 lb steps disagreed. Both sides now compute exactly, and the cases compare with
no tolerance.

Two more disagreements surfaced once "exactly equal" was the bar:

- A float `kg × 2.20462` lands a hair above the exact value for some weights (32.52 kg). Against a
  server threshold that is a fake top-weight record for re-logging your own best. Pounds are now
  integer arithmetic in the browser.
- The summary rounded its thresholds to 0.1 while the offline fallback didn't, so online and
  offline could answer "is this a record" differently. It sends them unrounded.

**And one bug the new first-workout rule exposed rather than caused.** `LogTab` read history as
`useHistory(activeSessionId ? personId : null)` — a null key, not a disabled fetch — so a workout
with no server id yet (a whole offline stretch) was folded against *no* history. Every offline
workout had been getting a volume badge for beating nothing; with the first-workout rule it got
none. `useHistory` now takes `{ fetch }`, and the fold reads the warmed cache.

**Worth keeping:** a hand-mirrored test pair proves only that two people wrote the same examples.
It says nothing about the inputs neither thought of, and rounding ties are exactly those inputs.
