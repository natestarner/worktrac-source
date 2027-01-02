---
paths:
  - "frontend/src/lib/**"
  - "frontend/src/hooks/**"
  - "frontend/src/api/**"
---

# Offline machinery internals

Each rule's full story and tests are under the same heading in
`docs/architecture/offline-reference.md`. **Several were expensive to find: read that section and the
incident before changing one.** Narrative: `docs/architecture/offline-mode.md`.

## Three connectivity states

1. **Online.** 2. **Lie-fi**: `navigator.onLine` is true but fetches are rejected. Any real response,
even a 5xx, resets the counter (`reachabilityMonitor.js`). 3. **Offline**: hard, or a manual pin.

`useOnlineStatus` is the single source of truth and **never reflects lie-fi**. Only the user leaves the
pin, after `probeReachability()`.

## The durable outbox

- **Order by `enqueueSeq`** (or `clientLoggedAt`), **never `submittedAt`**, which is re-stamped
  (`docs/incidents/2026-08-01-outbox-reorder-enqueueseq.md`).
- One mutation scope, strictly serial. `restoreOutbox` merges paused and unpaused writes into ONE sorted
  pass (`docs/incidents/2026-07-29-outbox-replay-order-deadlock.md`). `flushOutbox` restarts the same
  Mutation in place.
- **⚠️ Each write has a record of its own** (`worktrac-write:<account>:<login>:<writeId>`), and only two things
  remove one: the server has it, or a person took it back. Never put several writes in one record, and never
  read "not in memory" as "gone" (`docs/incidents/2026-12-27-queue-saved-before-it-was-read.md`).
- **⚠️ Taking a write back goes through `takeBack`**, never `getMutationCache().remove()`, which leaves the
  record: it is back at the next opening. For another login taking over that is the point
  (`clearOutboxMutations`).
- A workout's End still on its way can't be discarded (`staysQueued`): the device has put that workout away already.
- A record stays under the login that made it, even if the pointer moves. The older one-list queue is still
  read and moved over; that is tombstoned, and must stay as long as an older app can be updated.
- **⚠️ A write nobody tapped waits for `outboxRestored()`** (`WatchSync.jsx`), or it goes out ahead of older ones.
- **⚠️ One save at a time, the whole tap in the first** (`saveSoon`). A line of them is thrown away when Huddle
  is closed right after "Save all".
- **A write taken out of the queue is never sent** (`takenOut`): TanStack's own retry goes on without it, and
  would use the next login's token.
- No token: hydrate as paused; never send without `Authorization`.
- Unmapped temp ids throw a status-less error (`requireResolved…Id`). A 404 on an edit or delete replay
  is success.

### When a write stops retrying

| Case | Result |
|---|---|
| 5xx, timeout, rejected fetch, 408, 429 | Retries forever, backoff capped at 30s |
| A definitive 4xx, or `error.terminal` (dead dependency) | Retry loop ends; the write stays queued and gets a fresh try on reconnect, focus, login and boot |
| Success, 404 on edit/delete, or an explicit human action | Leaves the queue |

- Nothing leaves **because it failed**. `isDeadWrite` excludes 401. One exception, which loses nothing: an
  edit or delete refused with the code `READ_ONLY_PERSON` (`useLostEditNotice`); never by a bare 403.
- **A list that folds queued sets in asks `isQueuedSetOf`** which workout each is in, and `isSetOfExercise` whose
  and of what. Never the mutation key: sets from the Watch and from a timed review have only the bare one.
- **A dependent write dies with its dependency** (`dependencyIsGone`, a local check): one that can never
  succeed blocks everyone's queue (`docs/incidents/2026-09-04-outbox-wedged-by-orphaned-edit.md`). Any
  new dependent write needs an answer to "what if its dependency never lands?"
- **Delete an optimistic set through `deleteQueuedSet`**, never `cancelQueuedWritesForSet` directly: the
  create may already have been sent
  (`docs/incidents/2026-09-23-remove-mid-save-deleted-nothing.md`).
- Every reader of pending creates skips those with `isDeleteQueuedFor`.
- **Every fetch of a workout's sets goes through `withQueuedChanges`**: it puts back what is still waiting here.
- `App.jsx` awaits both id maps BEFORE `restoreOutbox`.
- An edit is a separate `EDIT_SET` against the `tempId`, never a changed create.

**MutationCache subscribers call `notifyManager.schedule`**, never `onChange` inline, and keep their
stable-reference guards.

## Persisted query cache

- **`maxAge` is 30 days and `gcTime` 20; never couple them.** `gcTime` above ~24.8 days overflows the
  timer and evicts everything at once.
- `shouldDehydrateQuery` persists anything holding data, whatever its last fetch did.
- **The persister is throttled at 1s and reloads are unpredictable**, so a restored entry can be wrong
  and look fresh. For any optimistic or "current" value:

| A restored copy is… | Treatment | Example |
|---|---|---|
| out of date | `refreshAfterRestore` | `routines`, `history` |
| actively wrong | a synchronous localStorage marker | `endedSessions.js` |
| never true | never fresh (`staleTime` 0) | the provisional `{ id: null }` liveSession |

- **`refreshAfterRestore` is opt-in per key**: only for keys that can never hold unsent state. Not
  `exercises`, `personExercises` or `liveSession`.
- **A destructive decision gates on `isFetchedAfterMount`**, never `dataUpdatedAt`.
- **Never await an invalidation of a key holding an optimistic row.** Working offline isn't evidence.
- **An optimistic write may PATCH an entry, never BUILD one**: return `undefined` when `rows` is
  `undefined`.
- `CREATE_EXERCISE`'s `onSettled` swaps in the server row, keeping the per-person overlay, before
  invalidating.

## Live and ended workouts

- `endedSessions.js` marks ended ids synchronously, the last ten per person. An End with no id records
  the pending creates' **tempIds** (`markCreatesEnded`), never a time.
- **Any write that opens a live workout joins `LIVE_CREATE_KEYS`** (`START_WORKOUT` does).
- **Never promote a session that has `endedAt` or that `isSessionEnded` names.** That branch still calls
  `refreshHistory`; never reduce it to an invalidation.
- A reader of the raw `liveSession` cache treats an ended session as absent.
- **`fetchLiveSession` is the ONE fetcher** of the key. It keeps a placeholder only on a `null` (or an
  answer naming an ended workout) while an unended create is queued. Don't cancel the in-flight fetch
  instead.
- `useLiveSession`'s `staleTime` is 0 for a `null` RESTORED from disk, never for one written this page.
  Before changing it, list every raw read and write of the key.

## Warming

`offlineCacheWarm.js` warms up to 6 people. History covers PRs and Trends. Only the boot warm passes
`afterRestore: true`.

## Cold boot and sign-in

- A network error or 5xx from `/me` boots from the snapshot; a real 401 goes to `/login`; no snapshot
  means the skeleton with unbounded retries, and a way out after `BOOT_STALL_AFTER_ATTEMPTS`.
- **Signing in is atomic** (`verifyNewSession`): get the new session, THEN discard the old snapshot and
  cache. On a non-4xx failure put the old token back; on a definitive 4xx don't
  (`docs/incidents/2026-09-02-cold-backend-login-strands-the-device.md`).
