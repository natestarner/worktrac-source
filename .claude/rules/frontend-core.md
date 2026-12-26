---
paths:
  - "frontend/src/**"
---

# Frontend invariants

Applies to all frontend source. Style: JavaScript/React, **2-space** indentation, oxlint
(`npm run lint`). Each rule's full story and tests are under the same heading in
`docs/architecture/frontend-reference.md`: **read that section before changing what a rule
protects.** Related rules, loaded with their own files:

| Topic | Rule file |
|---|---|
| Tokens, primitives, sticky and bottom chrome, modals, keyboard, refresh indicator | `frontend-styling.md` |
| Query keys, invalidation, History sync and drawing, PRs/Trends derivation | `frontend-cache.md` |
| Error boundaries, boot, sign-in state, the watchdog | `frontend-boot.md` |

## Every person has their own independent client-side state

Whatever a person is doing (tab, exercise, routine position, draft, past-session edit, timers)
**must survive switching to another person and back**. Pick the right mechanism:

1. **Server data**: a TanStack Query cache keyed by `personId`, always through the `queryKeys`
   factory (`api/queryKeys.js`), never inline. Account-shared reads (catalog, tags) omit the id.
2. **Ephemeral UI state**: `AppStateContext`'s `byPerson[personId]`.
3. **State that runs in the background for someone else** (rest timers): `UIContext`, by personId.

**For any new client state ask:** if two people traded off on this device, would one's state leak
onto the other's screen or be reset by the other? Global one-shots are the only exceptions: toasts,
the confirm dialog, the PR celebration.

- `START_ROUTINE_TOGETHER` is the one action writing several slices. Every routine start goes through
  `useRoutineStart.jsx`; every end through the one `END_ROUTINE_RUN` watcher.
- `HAND_OFF_ROUTINE_RUN` is the one way a routine leaves a slice without ending (`handedOffRuns`).

### Persisted state

- **A new `PERSON_DEFAULTS` field is a persisted-schema change.** Keep `HYDRATE`'s
  `{ ...PERSON_DEFAULTS, ...slice }` merge. Changing what an existing field means needs a
  `SCHEMA_VERSION` bump. Test the upgrade path, not just a fresh profile
  (`docs/incidents/2026-08-08-trends-hover-blank-page.md`).
- **State that must survive a teardown is written SYNCHRONOUSLY to localStorage** (UI state, auth
  snapshot, token). Never move it to IndexedDB, debounce it or rely on `pagehide`: `swUpdate.js`
  reloads just after every deploy (`docs/incidents/2026-08-14-routine-position-lost-to-async-persist.md`).
  The query cache and outbox stay in IndexedDB.
- Changing a backing store needs a one-time migration that drops the old copy only once the new
  write is confirmed.
- **⚠️ Persisted stores are keyed by (account, LOGIN)**, or a member opens on a sibling's person and
  drafts. The per-account migration is tombstoned to run once.
- `lastTab` resets to Log on a real sign-in only (`resetTab`/`freshLogin`). Anything that should
  behave like it uses the same plumbing.

## Writes: durable or online-gated

| Feature | Offline? |
|---|---|
| Log/edit/delete a set, session start/end, session note, favorite/unfavorite, create a custom exercise | ✅ `useDurableMutation` |
| Add/edit person, routine CRUD, tags, default unit, rest-timer preference, exercise rename/tags/custom fields, log a past workout, change its times or delete it, export, import and undo, delete account, Contact Us, check-in | ❌ `useGatedMutation` |

- Gated writes are gated because a replay would duplicate them. `useGatedMutation` supplies the error
  path; never open-code `try/finally` without a catch.
- **A gated write over free text persists its draft per person and clears it only on success**
  (`checkInDraft`, `contactDraft`). `ImportDataModal` instead stays open on failure with the file.
- `useRequireOnline` and `OfflineDisabledWrap` read `useOnlineStatus` only; they don't react to lie-fi.
- **A durable write is not a visible value.** For a new per-session value ask: is it blank while the
  session hasn't synced? If so derive it from `history`, or from the mutation's variables via
  `useMutationState`, excluding successes and definitive 4xx failures.
- **"Saving…" is only for a write's first in-flight attempt**; after that a row gets Edit/Delete. It
  covers LOG_SET creates only.
- **Never use the display predicate for a destructive decision.** `countQueuedWrites` decides what to
  show (and ignores writes only waiting their turn, #688); **`getUnsyncedWriteCount`** decides whether
  anything would be lost, and gates anything irreversible such as logout.
- **Every set write refreshes History through `refreshHistory`, and every id that may be a
  just-created exercise goes through `resolveExerciseId`** (`frontend-cache.md`).

## Adding an exercise that already exists opens it

`utils/exerciseDuplicates.js#resolveExerciseCreate` is the one derivation behind the Add modal's
note, button and save; `ExerciseService.add` repeats the rule server-side (`workout-data-model.md`).

- Not a connectivity branch: a cold catalog finds nothing and the create proceeds.
- **Matching is case-insensitive**, like SQL Server's collation.
- Opening an existing one adds or patches it in the picker optimistically, never BUILDS the list
  (`offline-internals.md`).
- `exercises.name` is `NVARCHAR(200)` with no `@Size`: keep `maxLength`, and drop the
  `(Time)`/`(Reps)` suffix rather than overflow, or a 500 blocks the whole outbox.

## Labels and text

- **Labels on one screen must not contain each other**: Playwright matches names by substring, RTL by
  full string. An icon button keeps the old text as its `aria-label`, verbatim.
- Don't split a string a test looks up into spans: RTL's `getByText` joins only direct text nodes.
- **One set format per place** (`utils/formatSet.js`): pills compact ("185lb×5"), sentences spaced
  (`formatSetSpaced`; the player's two-per-row tiles stay tight, or they run under the check), totals through `formatWhole`, never a bare `Math.round`.
- **Dates go through `localeFormat`** (`utils/datetime.js`), never `toLocale*String` with options.

**Never `return null` from a routed component** if nothing else would be on screen: an empty `#root`
is a white screen (`frontend-boot.md`).
