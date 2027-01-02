# Offline machinery internals: full reference

The complete reasoning behind these rules: what was tried, what broke, who decided and which test pins
it. The short rules that load while editing are in `.claude/rules/`: `offline-internals.md`. Change a rule there
first, then record the story here.


The mechanism behind the rules in `frontend-core.md`. Full narrative:
`docs/architecture/offline-mode.md`. Several of these were expensive to find — check
`docs/incidents/` before changing any of them.

## Three connectivity states, not two

1. **Online.**
2. **Lie-fi** — backend unreachable/erroring while `navigator.onLine` still reports `true`.
   Detected in `reachabilityMonitor.js`: every request outcome in `api/client.js` feeds a
   consecutive-failure counter; a real completed response (**even a 4xx/5xx — the server
   answered**) resets it to zero, only a genuine rejected fetch counts. 3 in a row ⇒
   `ConnectionTroubleBanner` suggests "Go offline".
3. **Offline** — auto hard-offline, or a user-elected manual pin.

`useOnlineStatus` reads TanStack's `onlineManager` and is the single source of truth every other
piece of offline UI/gating reads. It reflects hard offline or the manual pin — **never lie-fi**.

The manual pin (`offlineMode.js`) is device-global, re-applied at module load so it survives
reload. It is **only ever exited by the user**, and only after `probeReachability()` succeeds —
never auto-unpins on its own, even if the connection flickers back.

## Ordering: use `enqueueSeq`, never `submittedAt`

**Rule for any ordering or "pick latest" logic over queued mutations: key off an immutable,
app-assigned value (`enqueueSeq`, `clientLoggedAt`), never TanStack's own `submittedAt`.**

`submittedAt` is a framework timestamp **re-stamped to "now" on every re-execute**. Keying off it
made queued writes drift out of order on reload, and on a second reload sort *actually* wrong —
re-deadlocking the whole outbox. `enqueueSeq` (`outboxSequence.js`) is stamped once into a durable
write's own `variables` at first dispatch (`dispatchDurableWrite` / `useDurableMutation`) and never
touched again. `restoreOutbox`, `flushOutbox`, and `useOutboxItems` all sort by it (`byEnqueueOrder`).
See `docs/incidents/2026-08-01-outbox-reorder-enqueueseq.md`.

## The durable outbox

- Every offline-capable write shares one mutation scope (`OUTBOX_SCOPE_ID`) so queued writes
  replay **strictly serially, in enqueue order**. TanStack enforces *registration order into the
  scope's array*, not submit time — so `restoreOutbox` must merge paused and not-paused writes
  into **one** sorted pass before registering anything. Splitting into two batches is what caused
  `docs/incidents/2026-07-29-outbox-replay-order-deadlock.md`.
- `flushOutbox`'s stuck retry restarts the same `Mutation` object in place (`m.execute(...)`)
  instead of remove-and-recreate (which always re-registers at the end of the array). Safe only
  because a terminal-`'error'` mutation's retryer has fully settled, unlike a `'pending'` one.
- **⚠️ Each write is a record of its own in IndexedDB** (`worktrac-write:<accountId>:<userId>:<writeId>`), saved
  the moment it is made and at every change to it, separate from the query cache's persister, so neither the
  query cache's `maxAge` nor an app-update `buster` bump can silently drop a queued write. **Two things remove
  one: the server has it, or a person took it back** (`takeBack`: a set deleted before it was sent, a change
  discarded, "Discard all", signing out). Nothing else says anything about it. In particular a write that is
  not in memory says nothing: it may belong to another tab, to a login that has just gone, or not have been
  read back yet.

  Until 2026-12 the whole queue was one record, rewritten on every change. Whoever wrote it had to have
  read it, so it needed rules for when saving, and when deleting, was allowed, and each gap in them lost sets:
  two members on one device, a set from the Watch as the app opened, a failed read, the app killed while it
  opened, and two tabs, for which there was no rule at all
  (`docs/incidents/2026-12-27-queue-saved-before-it-was-read.md`).
- **The name of a record (`writeId`) travels in the stored `variables`**, so a write read back is still itself, and
  opening and signing in can both ask for the queue without doubling it. It starts with the time and a
  count, and IndexedDB hands records back in the order of their keys, so writes with nothing else to tell them apart go
  out in the order they were made. Order itself is still `enqueueSeq`.
- **A record is scoped by (account, LOGIN), not by account**, and by the login that MADE it. Two members of one
  household can sign in on the same device; under an account-only key member B's restore loaded member A's
  queued writes and replayed them under B's token, where the person guards refuse them. The key is fixed at the
  first save: the pointer can name somebody else while a write is still leaving, or because another tab signed
  in. `adoptOutboxScope` deliberately does **not** treat a null prior `userId` as a switch: that is a
  pre-upgrade device gaining an id, i.e. the same login, and `keepUnderThisLogin` moves its records.
- **⚠️ One save at a time, with the whole tap in the first (`saveSoon`).** A timed review's "Save all" for two
  people changes something seventeen times in a row. One save for each left a line of them, and leaving the
  page about 150 ms later threw away the ones still in it: sets, a "Keep for next time" and both finished routines,
  with nothing to show for it. Found on 2026-12-28 by a slow-connection run of
  `family-step-alternatives.spec.ts`. A save waits for the end of the tap and is one transaction, however long
  the review, and a page going away saves without waiting. A write still `idle` holds no variables and isn't
  saved.
- **A save that fails is tried again** at the next change and as the app is put away, always with what the
  record should say by then (`wanted`), never with what it said when it failed. One write that can't be stored
  never costs the others.
- **The queue as one list, from builds up to 2.5, is still read** (`readOlderLists`), and an App Store app can be updated
  from one of those at any time. Its writes get their own records first, and the list is removed only once all
  of them are saved. An older write is named by what it says, so a list read twice (Huddle closed in
  between, or a tab of the older build still open) gives the same writes, not more. The per-account list is shared
  by the whole household, so reading it is **TOMBSTONED**: at migration time the only login that account
  has ever had on this device is the one that wrote those entries, and without the bound whichever member
  signed in next would get them.
- Pinned by `outboxRecords.test.js`, `outboxKeepsEverything.test.js`, `outboxPersistence.test.js`, and in the
  browser by `offline-waiting-changes.spec.ts` and `member-device-handoff.spec.ts`.
- **Retries forever on transient failure** (`shouldRetryWrite`): 5xx, timeout, or statusless
  network error backs off (capped 30s) but never gives up. Only a definitive **4xx** — or a dead
  dependency, below — stops retrying, since a write that can never succeed would
  head-of-line-block the shared serial scope. 408/429 are carved out as retryable, and
  `isUnsyncedWrite` shares that carve-out through the same `RETRYABLE_4XX` set: as a bare 400-499
  range check it called those two already-delivered while retries were still running, which would
  have let the logout guard discard them silently.
- A dependent write resolving to an unmapped temp id throws a status-less error rather than
  dispatching a value the backend can't parse (`requireResolvedExerciseId` /
  `requireResolvedSetId`, via `exerciseIdMap.js` / `setIdMap.js`). Edit-set **and** delete-set both
  treat a replay 404 as success — the row is gone, so the end state is already reached, and a 404
  needs the server to have *answered*, which no degraded condition produces.
- **Gated on an authenticated session:** `flushOutbox`/`restoreOutbox` no-op or hydrate as paused
  when there's no token, rather than firing a write with no `Authorization` header — that 401
  could tear down a session that a moment later *does* have a valid token.

### A dependent write dies with its dependency — the anti-wedge rule

**Retrying forever is only correct while retrying can still change the outcome.** A mutation stays
`'pending'` for the whole of its retry loop, and TanStack runs only the first `'pending'` mutation
in a scope — so a write that can *never* succeed does not merely fail, it stops the entire outbox,
including writes made later while fully online. `docs/incidents/2026-09-04-outbox-wedged-by-orphaned-edit.md`.

`dependencyIsGone` (`queryClient.js`) answers that as a **local** question about the mutation
cache, never a network one, and stamps `terminal` on the unresolved-id error;
`shouldRetryWrite` honours it as its first clause.

| The create it depends on | Verdict |
|---|---|
| Present, paused/pending/retrying | **retry** — this is how a dependent waits for its dependency |
| **Absent** (cancelled by `cancelQueuedWritesForSet`, or evicted) | **terminal** |
| Present, terminal `'error'` (a quota 403 on an exercise create, say) | **terminal** |

- **This ends RETRIES; it never discards.** The write stays in the cache, stays persisted, stays
  listed. `flushOutbox` re-executes every errored outbox mutation in `byEnqueueOrder`, so a
  dependency that later succeeds takes its dependents with it in the same pass.
- **Deleting a not-yet-synced set must cancel every write targeting it**, not just the create —
  `cancelQueuedWritesForSet`, which is the source-level half of the same fix.
- **…but only while the create provably never left the device.** Cancelling removes a mutation
  from the cache; it cannot un-send a request, and TanStack cannot abort one. A create that is in
  flight, has failed an attempt (possibly with only the response lost), or was restored as
  `mayHaveBeenSent` lands anyway, and the deleted set survives on the server. Always delete an
  optimistic set through **`deleteQueuedSet`** (`offlineSetEdits.js`). It cancels only the
  provably-unsent (or dead), and otherwise queues a `DELETE_SET` against the create's **tempId**,
  which the serial scope runs after the create lands. Never call `cancelQueuedWritesForSet`
  directly from a delete path. `docs/incidents/2026-09-23-remove-mid-save-deleted-nothing.md`.
- **A create with a delete queued against it is still `pending`, but it's gone for the person.**
  Every reader that renders or counts pending creates must skip it via `isDeleteQueuedFor`
  (`useSessionEntries`, `ExerciseDetail`'s pending rows, `LOG_SET`'s confirmed-row seed,
  `useSessionRecap`'s tempId match). A new reader that forgets brings the set back on screen
  until the delete lands.
- **`App.jsx` must `await` both id maps BEFORE `restoreOutbox`, sequentially.** They were one
  `Promise.all`, and a restored dependent could beat its own mapping off disk. Survivable only
  while unresolved ids retried forever; now it would fail a write whose mapping is sitting in
  IndexedDB.
- **Any new dependent write needs an answer to "what if its dependency never lands?"**

### "Does the queue ever stop retrying?" — the exact answer

Asked directly, and worth answering precisely, because the intuitive reading of *"a durable write
retries forever"* is wrong in one direction and the intuitive fix is wrong in the other.

**Tier 1 — never stops, unconditionally.** Anything caused by connectivity or server health: 5xx,
502/503/504, cold start, DB down, pool exhausted, an aborted 15s request, a bare rejected fetch,
408, 429. Retries forever with backoff (capped 30s), at any attempt count. **No status code a
struggling backend can emit will ever end a write's retries**, and none of them can badge it or
discard it — under those conditions the mutation never even leaves `'pending'`/`isPaused`.

**Tier 2 — the retry LOOP ends; the write does not.** Exactly two things, and neither can be
produced by a degraded backend:

| Stop | What it is |
|---|---|
| A definitive 4xx (outside `{408, 429}`) | The server answered and rejected *this* write |
| `error.terminal` — a dead dependency | A purely **local** check (`dependencyIsGone`); never consults the network |

The write stays in the mutation cache, stays persisted, stays listed. And `flushOutbox` filters on
`state.status === 'error'` **with no check on why it errored**, so it gets a completely fresh
attempt on every reconnect, every tab-focus, every login and every boot. A dependent stuck behind a
create that 401'd recovers by itself after the next sign-in: the create sorts first by `enqueueSeq`,
lands in the same pass, and the dependent resolves behind it.

**Tier 3 — actually leaves the queue.** Success; a 404 on edit/delete (the row is gone, so the end
state is already reached — and a 404 needs the server to have *answered*); or an explicit human
action (deleting the set whose create it targeted, Discard, Clear all, logout). **Never because it
failed.**

One change has no Discard, and Clear all leaves it: **the end of a workout that is still on its way**
(`offlineSetEdits.js#staysQueued`; 2.7's end user test, number 25). The device has put that workout away already, so
without its End the next sets went to one nothing here showed or could end. Once the server has refused it, it can go.

An edit that ends that way was lost, and the banner used to go on to "All caught up." over it. The person
is told once, in a toast (`useLostEditNotice`, mounted in `AppShell`; Duet, 2026-12-25). It reads the
write's own outcome, never connectivity. A delete says nothing: gone is what was asked for.

The same hook drops an edit or delete the server refused because this login may only look at that person
(`PersonService.READ_ONLY_PERSON`), and says so. It is the one failure that leaves by itself: the set is on
the server as it was, and left in the queue it could never land ("1 change waiting to sync" for good;
regression, 2026-12-26). It goes by the code, never a bare 403, which a proxy can answer too. A refused
create stays, being the only copy.

`isDeadWrite` is the single predicate for "this can never land" (definitive 4xx, or `terminal`), and
it deliberately excludes **401**: a forced sign-out preserves the outbox and replays it after the
next login, so badging it would call a write dead that is one login away from landing.

**Why tier 2 exists at all**, given tier 1's absolutism: a `'pending'` mutation holds the single
serial scope, so a write retrying forever on something that can never be satisfied does not fail
alone — it stops the entire queue. *"Retry forever"* and *"the queue always drains"* are in direct
tension, and the resolution is that **retrying forever is correct precisely while retrying can still
change the outcome** — a question answered locally, never by asking the network.

## Editing a still-queued set

An edit is a genuinely separate, durable `EDIT_SET` write targeting the create's `tempId`, never a
mutation or re-dispatch of the create. There is **no public API to cancel an in-flight mutation's
retry loop**, and `Mutation.execute(newVars)` on a `'pending'` mutation skips the
`state.variables` update — in-place editing was never viable. Two accepted UX costs (a brief
revert-then-correct flicker; PR celebration reflecting the pre-edit value) are deliberate and
documented in `docs/incidents/2026-07-30-editing-queued-offline-set.md` — don't "fix" them into
connectivity-mode special-casing.

## Subscribing to the MutationCache: always `notifyManager.schedule`

Three hooks read queued writes straight off the MutationCache via `useSyncExternalStore` —
`useSessionEntries`, `useOutboxItems`, `useOutboxCount`. **Their `subscribe` callback must hand
`onChange` to `notifyManager.schedule(...)`, never call it inline.**

The cache emits *synchronously* from inside `notifyManager.batch`. A descendant of the subscribing
component can cause an emit during **its own** render (mounting a durable-write observer), which
lands mid-render for the subscriber — so an inline `onChange()` schedules a React update on a
component while a child is rendering, and React logs `Cannot update a component (LogTab) while
rendering a different component`. It recovers with an extra pass, but this is the same machinery
that produced an infinite-render loop before (hence the `dirty`-flag referential-stability guards
in `useSessionEntries`/`useOutboxItems` — keep those too).

`notifyManager.schedule` is exactly what TanStack's own `useMutationState` does for this job, so
batching and test-mode flushing (`notifyManager.setScheduler`) stay consistent with the library —
don't substitute a bare `queueMicrotask`/`setTimeout` or a `useEffect` hop.

Each of the three has a regression test that reproduces the warning by mounting a child **after**
the subscription is live (on a first render nothing is subscribed yet, so the bug cannot show —
a test that mounts parent and child together passes either way and guards nothing).

There is a **fourth** MutationCache subscriber: `LogTab.jsx`'s effect that migrates the selected
exercise from a temp id to the real one once a `createExercise` write syncs. It calls
`switchExercise` (a navigation) straight from the notification. It has not been observed causing
the warning — a create-success notification comes from a network response, not from a render — so
it was deliberately left alone rather than changed speculatively. **If the warning ever names
`LogTab` again after the three hooks above were fixed, this is where to look.**

## Cache lifetime: `maxAge` and `gcTime` answer different questions

`maxAge` is **30 days**; `gcTime` is **20 days**. They are deliberately NOT equal, and re-coupling
them is a regression.

- **`maxAge` must never expire while the session that could use it is still valid.** It was 24h,
  and the person most likely to need the offline copy is the one who has not opened the app in a
  while, whose backend has therefore scaled to zero. `persistQueryClient` re-stamps `timestamp` on
  every persist, so `maxAge` measures *time since this device last opened the app*, not data age —
  which makes the JWT's own 30-day life the natural bound. Below it there is a window where a
  still-valid session boots against a dead backend to an **empty exercise picker and cannot log
  anything**. Verified live at 25 days (pickable) and 31 days (not — correct; the token is expired
  and `login()` resets the cache anyway).
- **`gcTime` is not about restore at all.** Restore is `hydrate()` at boot and consults no timer.
  `gcTime` bounds how long an *inactive query* survives in memory **during a session**, so the real
  requirement is that it comfortably exceed a realistic continuous session — otherwise queries
  evaporate mid-session and the next throttled persist writes them out of the blob. An earlier
  comment in `queryClient.js` claimed it "must be >= maxAge"; that is stronger than the truth, and
  believing it is what dragged `maxAge` under the ceiling below and reopened the window above.
- **Only `gcTime` is capped, at 2³¹−1 ms (~24.85 days).** TanStack schedules GC with
  `setTimeout(..., gcTime)` and `isValidTimeout` rejects only non-numbers/negatives/Infinity, so a
  larger value passes the check and then **overflows the 32-bit timer and fires almost
  immediately** — evicting every inactive query within a millisecond and emptying what the
  persister writes. Node warns (`TimeoutOverflowWarning`); browsers are silent. `maxAge` is a plain
  `Date.now() - timestamp` comparison and is unaffected — that asymmetry is exactly why the two
  differ, and `queryClient.test.js` pins both halves.
- **Age is not staleness.** A longer `maxAge` is not a longer `staleTime`: restored entries are
  still revalidated at 60s the moment there is a network, `refreshAfterRestore` still force-refreshes
  its keys on every boot, and `OfflineDataNotice` still shows how old the data is.

## Query cache persistence

`shouldDehydrateQuery` (`queryClient.js`) persists a query whenever it holds usable `data`,
**regardless of its last fetch attempt's status**. TanStack's default (`status === 'success'`)
dropped queries the instant a background refetch failed, which during lie-fi + `swUpdate.js`'s
silent forced reload made cached sections boot data-less. See
`docs/incidents/2026-07-28-liefi-cached-sections-blank.md`. The cache is cleared on every auth
change (`resetQueryCache`).

## The persisted cache can resurrect an ended workout

The persister's write is **throttled** (persistQueryClient's 1s default; `persistOptions` sets no
`throttleTime`), and `swUpdate.js`'s `tryForceUpdate` silently reloads on ordinary navigation
whenever a new SW build is available — **always true just after a deploy**. A reload landing inside
that window boots from a snapshot taken *before* the most recent cache change.

For `liveSession` that is not merely stale. Its id feeds `ExerciseDetail`'s `contextSessionId`,
which gates `sessionSets` — and a restored session carries a **real** id, unlike the deliberate
`{ id: null }` offline placeholder `contextSessionId` is built to ignore. So a finished workout is
treated as live and its still-cached sets render under "This workout". Online the 10s `staleTime`
corrects it on the next refetch; **offline nothing can**, so it stands for the whole stretch.

`endedSessions.js` closes this with a **synchronous localStorage marker** written before the cache
clear (`EndWorkoutSheet`), which `useLiveSession` consults. localStorage specifically
because the write cannot be beaten by a reload — the same reasoning as `offlineMode.js`'s manual
pin and `outboxPersistence.js`'s scope pointer. The marker is never cleared and needs no
clearing: each id suppresses exactly one session, and session ids are never reused. It holds the
**last ten** ended ids per person, not one: two workouts ended offline replay as create, end,
create, end, and a single slot let marking the second unmark the first.

**Ending a workout with no session id yet** (its first set still saving, or everything logged
offline) has no id to mark. The End records the **tempIds of the pending live-set creates** instead
(`markCreatesEnded`), and when one lands, `LOG_SET`'s onSettled marks the session in its response
ended **before** the promotion guard runs. Without it, the response wrote the ended workout back as
live, and the next workout's sets were shown as part of it ("Set 2" on a first set) — for the
whole outage when degraded. tempIds, never the tap's time: `clientLoggedAt` is the device clock,
and a clock correction between the tap and the next set would misfile a new workout.
`docs/incidents/2026-09-23-end-workout-mid-save-resurrected.md`.

**A timed routine's `START_WORKOUT` is a live create too (phase 5).** It opens the workout before
any set, so `pendingLiveSetCreates` counts it (`LIVE_CREATE_KEYS`): an End tapped before it lands
records its tempId, and `fetchLiveSession` keeps the placeholder while it is queued. Any new write
that opens a live workout joins that set, or both bugs above come back for it.

**A server answer naming an ENDED workout is never promoted to live** — `LOG_SET` and
`START_WORKOUT` both check `endedAt == null` as well as `isSessionEnded`. A timed routine's review can
be saved days later and the server files its sets in the run's own, finished workout; promoting that
answer replaced today's workout on the device (or opened one when none was) for as long as the cache
held it. `reviewSave.test.js` pins both guards (red without each).

**That same branch must FETCH history, not just invalidate it.** A session marked ended there never
becomes live on the device, and `LogTab` fetches history only while one is (`fetch:
!!activeSessionId`), so an invalidation reaches nothing that acts on it. History then never learns
the workout existed, and degraded, the next workout's first set is celebrated as the first ever.
The resurrection bug had been doing that refresh by accident. It was a hand-written `prefetchQuery`
here; it is now `refreshHistory` (`frontend-core.md`), which every History writer uses and which
fetches whether or not anything observes the query — and also cancels a fetch still in flight from
before the End, which the old prefetch did not. **Never reduce `refreshHistory` to an invalidation.**

**Fixed (#326): a false record, online and in lie-fi, from a summary a workout out of date.** An
exercise's cached summary (keyed on "no live session") is fetched before a workout and never
refreshed when it ends, and the record check read it while its refetch was in flight — a round
trip online, the whole retry run in lie-fi — so a set could be celebrated as a "first time", or as
a record against a best already beaten. The priors are now the stronger of the summary's and
history's, and "Last time" (with the prefill it seeds) the more recent of the two (`log-screen.md` →
"Prior bests come from `exerciseSummary`, checked against `history`"). The "Last time" half was also
the root cause of `exercise-notes.spec.ts`'s lower flake: the reopened exercise's summary was fetched
before the workout's set had landed, so it had no last session, and nothing refetched it.
**The cache itself is unchanged**, deliberately: invalidating the no-session key when a workout
ends refreshes nothing, because TanStack refetches only *active* queries and the exercise screen
is usually gone by then, and forcing it would be a per-exercise fetch fan-out in exactly the area
that seesawed. `parity-stale-summary-record.spec.ts` reproduces it with no mid-save race (its
summary delay is the condition under test — locally a ~5ms round trip beats the tap), and
`parity-end-workout-mid-save.spec.ts` runs in every mode again.

**A reader of the RAW `liveSession` cache must treat an ended session as absent.** The hook
suppresses one, but the cache can still hold it (restored, or fetched back before its end reached
the server). `ExerciseDetail`'s placeholder seed kept it via `prev ?? placeholder`, so the new
workout got no placeholder — no banner, no dot. It now seeds over an ended `prev`.

**Any other cache entry whose staleness would be actively wrong rather than merely old needs the
same treatment** — a throttled persist plus a reload you can't predict means the query cache alone
can't be trusted to carry "this thing is over".

### A DESTRUCTIVE decision from a query gates on `isFetchedAfterMount`, never `dataUpdatedAt`

`dataUpdatedAt` **survives the persist/hydrate round trip**, so a restored entry reports itself
freshly fetched — it cannot distinguish "the server told us this" from "this came off disk".
`isFetchedAfterMount` can: TanStack derives it from the fetch count against the observer's own
initial snapshot, so hydrated data reads `false` until the network actually confirms it.

On its own that held only for a screen that mounted **after** the restore. The count is saved with the data,
so a screen already up while the copy was read back saw it rise from 0 and read `true`: somebody with a
routine was held on Explore by an empty list from the disk (WebKit, 1 run in 40). So the persister puts the
counts back to 0 as it reads (`queryClient.js#asNothingFetched`, tested in `savedScreens.test.js`).

`LogTab`'s "end a routine that no longer exists" gate read `dataUpdatedAt` and carried a comment
claiming it "stays 0/falsy until a REAL fetch has completed". It doesn't, and the gate only held
because `AppShell` (and `useOfflineCacheWarming`'s boot warm) happened to mount a frame before
`LogTab`, so `isFetching` was already true — an accident of render ordering that disappeared the
moment `ProtectedRoute`'s gate was tightened. It was also wrong offline in its own right: a
**paused** query reports `isFetching: false` while holding restored data, so it would destroy state
on evidence it could not revalidate. See
`docs/incidents/2026-09-02-cold-backend-login-strands-the-device.md`.

**Not acting is the correct degradation** for anything of this shape — the next confirmed fetch
reconciles it.

## Cache warming

`offlineCacheWarm.js` prefetches the logging essentials for up to `MAX_WARMED_PEOPLE` (6) household
members, not just the active person — a device hand-off mid-outage must still render. The PRs board
and Trends need nothing of their own: they are derived on the device from `history`
(`hooks/useStatsFromHistory.js`), so warming History warms them. Excludes `ExerciseDetail`'s
session-scoped queries (can't be enumerated without a session id). `exerciseSummary` is instead
derived client-side from the warmed `history` cache (`utils/exerciseSummaryFromHistory.js`), and
once stuck is preferred **over** `summaryQuery.data`, not just used when data is absent.

### A restored entry is "fresh" without being correct — the boot warm must override that

A rehydrated entry keeps the `dataUpdatedAt` it had when persisted, so it satisfies both the warm's
30s staleness check and the queries' own 60s `staleTime`. But the persister is **throttled at 1s**,
so anything changed in the last second before a reload was never written — and nothing then
refetches it until the **5-minute** warm tick. A routine created seconds before a reload therefore
vanished from the Routines tab for minutes (issue #146, seen as a lower e2e failure in
`reload-persistence.spec.ts`).

The boot warm — the one `useOfflineCacheWarming` fires once `isRestoring` clears — passes
`{ afterRestore: true }`, which drops `staleTime` to 0 **for keys marked `refreshAfterRestore`**.
Later warms (online transition, visibility, interval) deliberately don't: by then the cache is
what this page session fetched, and ordinary staleness is right.

**`refreshAfterRestore` is opt-in per key, and must stay that way.** It is only safe for
collections the server wholly owns:

| Key | Forced? | Why |
|---|---|---|
| `routines` | ✅ | routine CRUD is online-gated, so the cache can't hold an unsent routine |
| `history` | ✅ | no optimistic writer; invalidation-driven only. (The PRs board and Trends are derived from it on the device, so warming History warms them; there is no `prs` key any more.) |
| `exercises`, `personExercises` | ❌ | `insertOptimisticExercise` holds a **temp exercise** here while its create is still queued — refetching deletes it from the picker mid-flight |
| `liveSession` | ❌ | `EndWorkoutSheet` optimistically nulls it on end-workout |

**Before marking any new key, ask: can this key ever hold state that hasn't reached the server?**
If yes, forcing a refetch destroys it. That trade is the whole reason this is a per-key list and
not a blanket "invalidate everything after hydrate".

#### The same rule, outside the warm: never AWAIT an invalidation of a key holding an optimistic row

`refreshAfterRestore` is one way to destroy an unsent optimistic row; a plain
`await invalidateQueries(...)` at a call site is another, and the table above does not stop it.
`LogTab.handleExerciseCreated` awaited a refetch of `exercises` + `personExercises` and *then*
selected the exercise `insertOptimisticExercise` had just written into those very keys — so online
the row was evicted milliseconds before it was named, and the person landed back on the picker.

- **Read the optimistic row first, refetch never.** The write's own `onSettled` already invalidates
  the keys it touched, at the only moment a refetch can return the real row. A second invalidation
  at the call site is redundant *and* racing it.
- **This is also how a bug hides in all three degraded modes.** `invalidateQueries` on a *paused*
  query resolves immediately without fetching, and a lie-fi refetch fails while keeping its `data`
  — so the eviction only happens when the network actually answers. Offline "working" is not
  evidence; it can mean the request that breaks things never ran.
- **Selection restored from an earlier world needs a catch-up, not just a subscription.** LogTab's
  MutationCache subscriber only sees mappings recorded from the moment it subscribes, so it also
  resolves through `resolveExerciseId` *before* subscribing — a create that synced while the
  component was unmounted (another tab, during boot) otherwise leaves a temp id selected forever.

- **An optimistic write may PATCH a query entry; it must never BUILD one.** `setQueryData` calls
  `queryCache.build()`, so writing to a key with no entry *creates* it -- holding whatever that one
  updater returned, stamped `dataUpdatedAt = Date.now()`. A create replayed from the outbox has no
  component behind it and the cache it was queued against may be gone (cleared on an auth change,
  or dropped by the `maxAge` / `buster` the outbox deliberately does not share), so this is a
  reachable state, not a hypothetical. The result is a catalog whose only member is that one
  exercise: online the following invalidation repairs it in a round trip, but a replay can land on
  any tab, and with no observer to refetch -- or offline before it lands -- that stands as the
  person's entire library. **Return `undefined` from the updater when `rows === undefined`**;
  TanStack then skips the write entirely. Applies to `CREATE_EXERCISE`'s `onSettled` and to
  `AddEditExerciseModal`'s open-an-existing-exercise favorite alike.
- **Reaching the screen sooner means the temp->real swap now happens WHILE someone is using it, so
  the swap must reconcile from the response.** `CREATE_EXERCISE`'s `onSettled` replaces the
  optimistic row with the server's row in both keys *before* invalidating. Invalidating alone only
  marks them stale: the real row lands a round trip later, and LogTab's selection has already moved
  to the real id -- so for that whole window neither id is in either list, `selectedExercise` is
  `null`, and `ExerciseDetail` unmounts back to the picker. It ate the first tap on a just-created
  timed exercise's Time field. Same rule, and the same `data`-is-defined inertness argument, as
  `LOG_SET`'s reconciliation. Keep the per-person overlay (`isFavorite`/`tags`) when swapping --
  `ExerciseDto` doesn't carry it, and a blind overwrite drops the exercise out of the picker for the
  same round trip.

`docs/incidents/2026-08-19-exercise-create-navigation-lost-online.md`; guarded by
`parity-exercise-create.spec.ts` (all four modes) and `LogTab.test.jsx`'s never-settling refetch.

### A value the CLIENT invented has no honest `dataUpdatedAt` at all

Stronger than the case above, and it needs the opposite fix. `setQueryData` stamps
`dataUpdatedAt = Date.now()` whether the value came from the server or from us — so an optimistic
placeholder is persisted looking exactly like a fresh fetch, and after a reload it satisfies **every**
staleness check in the app (the query's own, the global 60s, the warm's 30s). It is not stale; it was
never true.

`logSetMutation.onMutate`'s provisional `{ id: null }` liveSession is the live example. Restored, it
kept `contextSessionId` null forever, so `sessionSets` never ran and a synced set was missing from
"This workout" (`docs/incidents/2026-08-12-provisional-live-session-restored-as-fresh.md`).
`useLiveSession` closes it with a **per-query** `staleTime` function — a session with no server id can
never be fresh — so the entry still renders while offline (the refetch merely pauses) but is
revalidated the moment there is a network.

**A fetched `null` does not replace the placeholder while this person has an unsynced live-set
create** (`lib/liveSession.js#fetchLiveSession`, fixed 2026-11-02). The server cannot know about a
workout until one of its sets lands, so until then its honest answer is "none" (204) — and that
answer used to wipe the placeholder. Online it lasted one create round trip (opening the End dialog
mid-save closed it again; this was recorded here as an accepted cost on 2026-09-23). In **offline
mode** it lasted the whole stretch: the network still works there, so a fetch already on the wire
when the pin went on landed after the first set, the bar vanished, the next set seeded a second
placeholder from its own time, and the recap dropped every set before it
(`docs/incidents/2026-11-02-late-live-session-answer-splits-workout.md`).

- **`fetchLiveSession` is the ONE fetcher of `queryKeys.liveSession`** — `useLiveSession` and
  `offlineCacheWarm` both call it. TanStack runs whichever `queryFn` last set the query's options,
  so a second inline `getLiveSession` would quietly bring the bug back half the time.
- **It only ever keeps a placeholder, and only on a `null`.** A real session always replaces it
  (that is how it gets its id), a `null` over a `null` stays `null` (End workout writes that), and
  with nothing queued the `null` clears it as before.
- **An answer naming a workout this device already ENDED counts as a `null` (2026-11-25).**
  Ending one workout and starting the next straight away leaves the End in flight, so a read that
  left before it landed names the ended workout. As "a real session" it replaced the new
  workout's placeholder; `useLiveSession` suppresses an ended id, so the bar vanished for a round
  trip and closed an open "End this workout?" sheet (`SessionBar`). The check is `isSessionEnded`
  on the answer, before the real-session shortcut. With nothing queued it is returned as answered,
  exactly as before. `session-bar-back-to-back.spec.ts` (red 5/5 without it) and
  `liveSession.test.js` pin it; `docs/incidents/2026-11-25-ended-session-answer-blinks-session-bar.md`.
- **A create the End recorded (`markCreatesEnded`) does not count.** It belongs to a finished
  workout, and a reload inside the 1s persist window can restore that workout's placeholder.
- **Not "cancel the in-flight fetch when seeding" — that was considered and rejected.** After a
  reload mid-workout, that fetch may be the one bringing back the REAL session; cancelling it in
  offline mode left `contextSessionId` null and the workout's synced sets off "This workout" for the
  whole stretch (the 2026-09-22 shape).

The mid-save End race is fixed separately
(`docs/incidents/2026-09-23-end-workout-mid-save-resurrected.md`).

**Any new optimistic `setQueryData` that writes a value the server has never confirmed needs one of
these three**, and which one depends on what a restored copy would be:
| Restored copy is… | Treatment | Example |
|---|---|---|
| merely out of date | `refreshAfterRestore` | `routines` |
| actively wrong | a synchronous localStorage marker beside the cache | `endedSessions.js` |
| **never true at all** | never let it count as fresh (`staleTime` 0 for that shape) | the provisional liveSession |

**The throttle makes a server answer stale too, not only an invented one.** A reload inside the
1s persist window restores whatever the entry held a second ago — with a `dataUpdatedAt` that says
"just fetched". `liveSession` is `null` right up until the first set of a workout lands, so a
restored `null` hid a workout that had just started (it showed as "Last time") until something
happened to refetch. `useLiveSession`'s `staleTime` is therefore 0 for a `null` **restored from disk**
(`dataUpdatedAt < PAGE_LOADED_AT`) as well as for `{ id: null }`.

- **⚠️ Never for a `null` written during the page.** `EndWorkoutSheet` writes one, and
  refetching it at once pulls the ended session back into the raw cache while the end is still in
  the outbox — `ExerciseDetail`'s `prev ?? provisional` then keeps it and the next workout inherits
  its sets. `isSessionEnded` does not help there: it filters the hook's return, not the cache.
  That was the first version of this fix, and lower caught it.
- **Ask of any entry that decides what the screen treats as *current*: what would a copy from one
  second ago make the app believe?** And before changing when it refetches, list every raw
  `getQueryData`/`setQueryData` on the key.
`docs/incidents/2026-09-22-restored-no-session-hides-first-set.md`.

## Cold boot offline

`AuthContext` boots authenticated-but-`offline:true` from a saved identity snapshot when `/me`
fails with a network error or 5xx and a token + snapshot exist; a real **401 still bounces to
`/login`**. With **no snapshot yet**, a transient `/me` failure holds the loading skeleton and
retries with capped doubling backoff instead of signing out. Requires the production service
worker to precache the app shell — **disabled in `vite dev`** and Vitest.

### Signing in must be atomic: acquire, THEN discard

`verifyNewSession()` is the one choke point for `login()` and `confirmEmail()`. It sets the token,
awaits `/me`, and only then discards the previous household's snapshot and query cache — and on
any non-4xx failure it **puts the previous token back**.

Getting this backwards is the root cause of the 2026-09-02 white screen
(`docs/incidents/2026-09-02-cold-backend-login-strands-the-device.md`). The old order tore
everything down first, so a `/me` that timed out left a **valid token, no snapshot, no persisted
cache** — a combination the boot effect above can only read as "retry forever", producing a boot
skeleton with no exit that a reload reconstructs every time.

- **`resetQueryCache()`/`clearAuthSnapshot()` must never run before the replacement is in hand.**
  They are still required — account-shared keys (catalog, tags) carry no accountId — but a sign-in
  that never completed must not cost the CURRENT session its offline copy.
- **Don't restore the token on a definitive 4xx.** `api/client.js` has already cleared it and run
  the unauthorized handler; putting it back resurrects a session the server just rejected.
- **The boot retry is unbounded on purpose, but its VISIBILITY is not.** After
  `BOOT_STALL_AFTER_ATTEMPTS` unreachable attempts with no snapshot, `bootStalled` lets
  `ProtectedRoute` show a real way out while the retry keeps running underneath and heals the
  screen by itself. Three attempts, because lower's ~35s cold start against a 15s client abort
  makes attempts 1–2 failing the *ordinary* path, not a fault.
