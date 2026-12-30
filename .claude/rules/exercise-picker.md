---
paths:
  - "frontend/src/components/log/LogTab*"
  - "frontend/src/components/log/ExercisePicker*"
  - "frontend/src/components/log/ExerciseSearchScreen*"
  - "frontend/src/components/log/searchRoute*"
  - "frontend/src/components/log/useExerciseScreen*"
  - "frontend/src/components/log/starterExercises*"
  - "frontend/src/components/log/ReadyMadeShelf*"
  - "frontend/src/components/log/useReadyMade*"
  - "frontend/src/routes/AppShell*"
  - "frontend/src/components/layout/TabsNav*"
  - "frontend/src/utils/exerciseSearch*"
  - "frontend/src/hooks/useChipRowOverflow*"
---

# Finding an exercise: search screen, routes, picker

Full story and tests: `docs/architecture/log-screen.md` ("Search is its own SCREEN", "The picker is
BOUNDED"). **Read `docs/architecture/exercise-search-history.md` before changing search**: three
earlier designs broke on the iPhone keyboard because the tapped field moved while it opened.

## Search is its own screen, opened by a tap that focuses its field

The Log page's "field" is a **button** (`SearchTrigger`, "Search all exercises"), never an `<input>`.

- **The order inside the tap is the design** (`LogTab#openSearch`, a **click** handler, never touch):
  1. push the route first, so the browser saves the page's scroll for Back;
  2. `flushSync` `exerciseSearchOpen` on, chrome hidden in the same render;
  3. `window.scrollTo(0, 0)`;
  4. `focus({ preventScroll: true })`.
  Don't move the push later, and don't use `history.scrollRestoration`.
- `exerciseSearchOpen` lives in UIContext because `AppShell` hides the chrome by CSS class
  (`.app-shell--searching`), never by unmounting or wrapping. Not per person, not persisted.
- The route `/app/log/search` follows the state, only for Back. Both routes render the same `LogTab`.
- **Closing:** Cancel/Escape is `navigate(-1)` when we pushed, and the typed text goes with the
  screen (don't persist it). Browser Back needs both the route change and the `popstate` listener.
- **Choosing an exercise** REPLACES the search entry with `keptSearchState` and pushes the exercise,
  so Back reopens the same results, unfocused (on a POP only). Arriving with nothing kept goes to
  `/app/log`.
- **The Log page stays mounted, `hidden`**; the Add exercise dialog renders outside it. Searching
  never changes the page behind it.
- **Nothing on the screen is fixed, sized from JS, scroll-locked or moved.** Don't add a scroll lock,
  touch guard, keyboard padding or visualViewport box: each was tried and caused its own bug.
- An empty field lists the whole library A–Z (`allSearchableExercises`), never by use.
- **⚠️ The list draws AFTER the tap** (`useDeferredValue(true, false)`), or the keyboard waits up to
  1.4s on a phone.
- It waits for the LIBRARY (`useExercises` `loading`), not the person's list. `unavailable` is on
  `resilience.md`'s register.
- Enter blurs the field; scrolling doesn't. The region is named "Exercise search", not "Search all
  exercises" (Maestro matches labels).
- e2e: use `support/exercises.ts` (`searchTrigger`, `searchFor`, `searchField`, `searchScreen`,
  `closeSearch`), never `getByPlaceholder(...)` on the Log page.

## An open exercise is a ROUTE (`/app/log/exercise/<id>`)

Back and Forward are the browser's own. **Don't put the selection back in `AppStateContext`**, or
sync state to history with effects (that failed 22 e2e specs).

- **`useExerciseScreen()` is the one way**: `openExercise` pushes; `switchExercise` REPLACES (routine
  step, temp→real id); `closeExercise` opens the Log page as a new screen.
- Deleting the open exercise is `leaveDeletedExercise` (`useGoBack()`), not `closeExercise`.
- The link is "← Log", a destination, not "← All exercises".
- **`lastLogPath` is per person, and a person switch must not write it** (`recordedTabRef`), or one
  person's exercise opens under another. It never holds the search route. `AppShell` uses it once, on
  a cold start at `/app/log`.
- The Log tab is a plain `Link`, lit on every `/app/log` path, not a `NavLink`.
- `main.jsx` keeps `useTransitions={false}`.

## The picker is BOUNDED but never REORDERED

- **Never rank by recency or frequency**: a list that re-sorts can't be learned. Keep the
  alphabetical order; don't add `lastLoggedAt` or `logCount` to `PersonExerciseDto` for this.
- **Bound by ROWS** (`--picker-chip-rows`), not items. A test pinning an item count is wrong; use a
  390px viewport.
- The clip is pure CSS; `useChipRowOverflow` only measures. `.picker-chip` pins its height and stays
  one line, or the clip lands mid-row. Full name in `aria-label`; picture from the catalog by id.
- **Overflow is `inert`, not removed** (removing it oscillates). It still passes `toBeVisible()`.
- The disclosure sits below its list, the chevron flips, and each label names its noun ("Show all 40
  favorites") as a direct text child.
- **Five starters** (`starterExercises.js`), below the person's own and less any they have, until they have
  five exercises (`startersFor`): fixed list and order. Names are LIBRARY names, so a rename migration drops one. The list
  learns of the first set from `LOG_SET`'s `onSettled`, which skips a list holding a temp exercise.
- **With no routine, the page opens on a shelf** (`ReadyMadeShelf.jsx`, `useReadyMade`; Nate, 2026-12-27): their last
  workout from the day after it, then Explore's, with the program "Strong Start" second while it is published. Gone once they have a routine or close it (the same stored
  dismissal as the line it replaced, which still shows where there is nothing to put on the shelf).
- **Only the person stars.** Saving, copying or adding a routine stars nothing (Nate, 2026-12-26). A star
  shows through `utils/favoriteRows.js`, on that person's list only, never the shared catalog.
- **`onlyInRoutines` rows are never drawn here**: a private client's step whose exercise isn't in their
  catalogue, sent so the step can open (`PersonExerciseService.listForPerson`).
- Routines are a sideways row of four, then `AllRoutinesCard` for the rest (five are all shown), with "View
  all N" (past one) and, for a mouse, `ScrollArrows`; no expand in place. The row keeps its place per person. Any sideways card row takes the same pair (`useSideScroll`). Favorites are a grid of
  picture and name.
- Expanded state is local, with `key={activePersonId}` on `<ExercisePicker>`, or it leaks to the next
  person.
