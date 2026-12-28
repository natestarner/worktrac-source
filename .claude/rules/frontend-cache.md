---
paths:
  - "frontend/src/api/**"
  - "frontend/src/lib/**"
  - "frontend/src/hooks/**"
  - "frontend/src/components/history/**"
  - "frontend/src/components/prs/**"
  - "frontend/src/components/trends/**"
  - "frontend/src/utils/statsFromHistory*"
  - "frontend/src/components/history/blockHeightEstimate*"
---

# Frontend cache: invalidation and History

Full story, measurements and tests: `docs/architecture/frontend-reference.md`, from "A set write
invalidates every view derived from sets" on. Server half: `backend-core.md` and
`docs/architecture/history-sync.md`.

## A set write refreshes every view derived from sets

`LOG_SET`'s `onSettled` and `reconcileSetChange` refresh **all** of `sessionSets`, `exerciseSummary`
and `history`. PRs and Trends have no keys: they derive from `history`. Derive new reads from it too;
if one must be its own server read, add it to both handlers and ask "is it right five seconds later?"

- **Invalidate the key the screen READS.** The session id captured at dispatch may be `null`: take it
  from the response (`data?.session?.id`, `data?.sessionId`). `DELETE_SET` is the exception. Test with
  a **real cache**, never a spy on `invalidateQueries`
  (`docs/incidents/2026-07-30-editing-queued-offline-set.md`).
- **Resolve the EXERCISE id with `resolveExerciseId`**, in every write that can target a just-created
  exercise and every reader of queued writes
  (`docs/incidents/2026-11-24-new-exercise-sets-vanish-on-reconnect.md`).
- **A `sessionSets` patch goes through `offlineSetEdits.js#patchSessionSets`**, which cancels a refetch
  already in flight first; that refetch's older answer would undo an offline edit or delete.
- **A person's routines are fetched only through `fetchRoutines`** (`lib/routineList.js`): it puts the choices and
  raised targets still queued back on the answer, which may be older than the tap.
- **An invalidation during a FIRST load is swallowed**, warms included. Cancel, then invalidate, but
  only where nothing writes into the key mid-fetch (not `sessionSets` or `exerciseSummary`). Assert
  with `vi.waitFor`
  (`docs/incidents/2026-09-24-trends-first-load-swallows-invalidation.md`).

## PRs and Trends: `useStatsFromHistory` + `statsFromHistory.js`

Proven equal to `StatsService` by `shared/record-rules/stats-from-history-cases.json` (`trends.md`).

- The workout in progress is folded in, queued sets included, **not gated on a live session
  existing**.
- A saved set stays until History has caught up (`confirmedAfter`, `lib/confirmedSets.js`).
- **`unavailable` never renders as "no workouts"**; the tabs say they need a connection.
- Not folded by design: queued edits and deletes of synced sets, and sets queued into a past workout.

## History is held a month at a time

`queryKeys.history(personId)` holds `{ format: 2, months, checked, fullSyncedAt }`, not a list.

- **Read it through `select: flattenHistory`.** It passes a plain array through (caches from old
  builds, tests): keep that.
- **With nothing held, return the one frozen `NO_HISTORY`, never `?? []`**; the same for any hook's
  default (`docs/incidents/2026-11-24-empty-history-render-loop-delayed-outbox-persist.md`).
- Every fetcher passes `readCached`. A reply listing a month neither sent nor held THROWS; never drop it.
- **Keep the rolling check** (`auditFor`): it is the only thing that catches a fingerprint or merge
  bug, and it reports drift (`findAuditDrift`). `checked` lives beside `months`. No timer-driven full
  download; a full one runs only when the person asks (`lib/historyReload.js`, `LOADED_URL` captured
  once).
- History has no optimistic writer. Keep it so.

### ⚠️ Every write goes through `refreshHistory(client, personId)`

Never a bare `invalidateQueries`: it cancels a stale fetch and fetches whether or not anything
observes.

- Pass `historyScopeFor(...)` when the workout is known; nothing when it can't be named. **A scoped
  reply replaces only its `scope` months.**
- **A scope is owed until a refresh completes**: each refresh sends the union of unpaid scopes, read
  when the request goes out. Don't simplify the debt away.
- **Cancelling an ordinary sync makes the next refresh ordinary.** The warm uses `refreshHistory`,
  never `prefetchQuery`, JOINS an ordinary sync in flight and replaces only a scoped one.
- Changes to everyone's History (exercise rename, plan change) use `refreshHistoryForEveryone`.
- Every parity spec ends by comparing persisted History with the server
  (`support/historyConvergence.ts`). Never opt one out.

### ⚠️ History DRAWS a page at a time but HOLDS everything (`useGrowingList.js`)

Only the DOM is paged; search, dates, counts, badges, PRs and Trends read it all.

- Anything needing a workout on screen calls `showThrough` first; e2e uses `revealBlock`.
- **`SessionBlock` is memoized: every prop must stay stable.** Per-block styles are CSS classes (the
  chevron's transform stays inline).
- `.history-block` keeps `content-visibility: auto` and `scroll-margin-top`. **Jump instantly, never
  smoothly**, through `jumpAndSettle`'s loop: Safari has no scroll anchoring.
- **Changing a block's layout means re-measuring in real WebKit and re-fitting
  `blockHeightEstimate.js`**, never editing its test numbers by hand.
