import { delMany, getMany, keys, set, setMany } from 'idb-keyval';
import { MutationObserver, dehydrate, hydrate } from '@tanstack/react-query';
import { getAuthToken } from '../api/client';
import { byEnqueueOrder, seedOutboxSeq } from './outboxSequence';
import { newId } from '../utils/id';

// The durable write outbox: every not-yet-synced (outbox-scoped) mutation, each kept in a record of its own
// in IndexedDB -- deliberately separate from the query cache's persister.
//
// ⚠️ ONE RECORD PER WRITE. Its record is saved the moment the write is made, under the login that made it, and
// removed for one of two reasons: the server has it, or a person took it back (`takeBack`). Nothing else
// touches it: not another write, another tab, another login, the app opening or closing. Until 2026-12 the
// queue was ONE record holding the whole list, so everything that saved had to have read everything first,
// and each way of not having done so lost sets (docs/incidents/2026-12-27-queue-saved-before-it-was-read.md).
//
// Why separate (hardening #1): the query cache is discarded on restore if it's older than its
// `maxAge` (30 days) or if `QUERY_CACHE_BUSTER` changes. Unsynced
// WRITES must survive both -- an offline gap longer than that, or shipping a new build while a user holds queued
// writes -- so they cannot live in that same age-limited, buster-gated blob. This store has no age
// limit and no buster: a queued write persists until it actually syncs.
//
// Durability is NOT tied to TanStack's "paused" mutation state (a prior version of this file was).
// A write that's actively retrying against a failing-but-reachable server, or one that has
// terminal-errored (a run of transient failures, or a 4xx like an expired session), is just as
// unsynced as a paused one and must survive a kill/reload exactly the same way -- see
// `shouldDehydrateMutation` below. Every durable write is idempotent by design (see
// registerOfflineMutationDefaults in queryClient.js), which is what makes it safe to persist and
// later re-dispatch a write that may have already partially reached the server.
export const OUTBOX_SCOPE_ID = 'offline-outbox';

const RECORD_PREFIX = 'worktrac-write:';
// Where builds up to 2.5 kept the whole queue as one list. Read, moved into records, and never written.
const OUTBOX_KEY_PREFIX = 'worktrac-outbox:';
// Pre-per-account single global key, from before outbox entries were scoped per account.
const LEGACY_OUTBOX_KEY = 'worktrac-outbox';
// Which LOGIN's queued writes currently live in the in-memory mutation cache, so persist/restore
// know which login's records to use without threading identity through every mutation dispatch site.
// Kept in localStorage (synchronous, so it's already known at boot before any React context
// mounts) and kept current by AuthContext at every real login/boot/token-refresh -- see
// `adoptOutboxScope` there. Deliberately NOT cleared on a 401 (the queued writes still belong to
// whoever's session just expired, and must survive until they log back in); only an explicit
// logout's full discard touches it (see takeBackEverything).
//
// ⚠️ SCOPED BY (account, user), NOT BY ACCOUNT ALONE -- and that distinction is the whole point of
// this change. With member logins, two people in the SAME household can sign in on one device.
// Under the old account-only key `adoptOutboxAccount` saw no change between them, so it did not
// evict: member B inherited member A's queued writes and replayed them under B's token, where the
// person guards reject them as writes onto somebody else's data. They would then sit as dead
// writes needing a human to discard -- A's work, lost from B's screen, in B's outbox.
const OUTBOX_SCOPE_KEY = 'worktrac-outbox-scope';
// The account-only pointer this replaced. Read once, to carry an in-flight upgrade across.
const LEGACY_OUTBOX_ACCOUNT_KEY = 'worktrac-outbox-account';
// Marks a per-account key as already adopted into a composite one, so the fallback below runs at
// most ONCE per account per device. See readOlderLists for why that bound is load-bearing.
const MIGRATED_PREFIX = 'worktrac-outbox-migrated:';

const idbAvailable = typeof indexedDB !== 'undefined';

export function setOutboxScope(scope) {
  try {
    if (scope?.accountId == null) localStorage.removeItem(OUTBOX_SCOPE_KEY);
    else {
      localStorage.setItem(
        OUTBOX_SCOPE_KEY,
        JSON.stringify({ accountId: String(scope.accountId), userId: scope.userId == null ? null : String(scope.userId) }),
      );
    }
  } catch {
    // Private-mode / quota / disabled storage: falls back to the 'unknown' bucket below.
  }
}

export function getOutboxScope() {
  try {
    const raw = localStorage.getItem(OUTBOX_SCOPE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.accountId != null) return { accountId: parsed.accountId, userId: parsed.userId ?? null };
    }
    // Upgrade path: the account-only pointer this replaced. A device that was mid-outage when the
    // upgrade landed still has queued writes under the per-account key, and returning its account
    // here is what lets readOlderLists find them.
    const legacyAccountId = localStorage.getItem(LEGACY_OUTBOX_ACCOUNT_KEY);
    return legacyAccountId ? { accountId: legacyAccountId, userId: null } : null;
  } catch {
    return null;
  }
}

// True once this account's per-account key has been folded into a composite one on this device.
function migrationDone(accountId) {
  try {
    return localStorage.getItem(`${MIGRATED_PREFIX}${accountId}`) === '1';
  } catch {
    // Unreadable storage (private mode, disabled site data) means "not migrated", which retries the
    // adoption rather than skipping it. Losing writes is the failure that matters here; re-adopting
    // an already-adopted key is a no-op, since adoption deletes it.
    return false;
  }
}

function markMigrated(accountId) {
  try {
    localStorage.setItem(`${MIGRATED_PREFIX}${accountId}`, '1');
  } catch {
    // Losing the tombstone only means the fallback may run again -- see readOlderLists' note on
    // what that would cost, and why it is bounded rather than dangerous.
  }
}

// Every function below takes an optional explicit accountId (used by tests, so they don't need to
// touch localStorage) and otherwise falls back to the live pointer above -- which is what every
// production call site relies on, since it's the only way to reach "whichever account is current"
// from outside the React tree (App.jsx's boot effect runs above AuthProvider).
function outboxKeyFor(scope) {
  const resolved = scope ?? getOutboxScope();
  if (resolved?.accountId == null) return `${OUTBOX_KEY_PREFIX}unknown`;
  // A scope with no userId is a pre-member-logins device mid-upgrade; it stays per-account until the next
  // /me supplies a userId (keepUnderThisLogin).
  return resolved.userId == null
    ? `${OUTBOX_KEY_PREFIX}${resolved.accountId}`
    : `${OUTBOX_KEY_PREFIX}${resolved.accountId}:${resolved.userId}`;
}

// Every record of one login starts with this, and with no other login's. The colon at the end is what keeps
// login 1 from reading login 12's.
function recordPrefixFor(scope) {
  const resolved = scope ?? getOutboxScope();
  return `${RECORD_PREFIX}${resolved?.accountId ?? 'unknown'}:${resolved?.userId ?? ''}:`;
}

const isDurable = (mutation) => mutation.options.scope?.id === OUTBOX_SCOPE_ID;
export const waitingIn = (queryClient) => queryClient.getMutationCache().getAll().filter(isDurable);

// Which record a write is in. It travels in the stored `variables`, so a write read back is still itself.
// Starts with when it was made: records are read back in the order of their keys, so two writes with nothing
// else to tell them apart (outboxSequence.js) still go out in the order they were made.
const ids = new WeakMap();
let made = 0;
const newWriteId = () => `${Date.now()}-${String(made += 1).padStart(6, '0')}-${newId()}`;
function idOf(mutation) {
  const { writeId } = mutation.state.variables ?? {};
  if (writeId) return writeId;
  if (!ids.has(mutation)) ids.set(mutation, newWriteId());
  return ids.get(mutation);
}

// ⚠️ mutation -> the record it was saved in and what that says. The key is fixed when the write is first saved,
// never worked out again: while another login takes over, the pointer already names them and the last one's
// writes are still leaving.
const saved = new WeakMap();
// What this page last wanted each record to say, null once it is to go. A failed save tries this again, never
// what it had, and a record read just before it went does not come back.
const wanted = new Map();

// Resolves once this page has read back what an earlier one left queued (or found that it can't).
let markRestored;
let whenRestored = new Promise((resolve) => { markRestored = resolve; });

// For a write nobody tapped, made while the page is still starting (WatchSync.jsx). It can't harm the stored
// ones, but writes are sent in the order they join the queue, and this one is the newest.
export const outboxRestored = () => whenRestored;

// ⚠️ One save at a time, with everything since in the next one, and a whole tap in the first. A review's "Save all"
// for two people changes something seventeen times in a row: saved one after the other, closing Huddle before
// they had all been through kept one set, with the others and the choices gone for good.
const toSave = new Map(); // record key -> the record, null to remove it
const failed = new Set(); // keys, for the next try: at the next change, or as the app is put away
let saving = null;

function want(key, record) {
  wanted.set(key, record);
  toSave.set(key, record);
}

// What restoring needs and nothing else, for a write whose error or context the store refuses to copy.
const bare = ({ state, ...record }) => ({
  ...record,
  state: { ...state, context: undefined, data: undefined, error: null, failureReason: null },
});

// Some browsers throw instead of answering "no" when storage is off (private windows).
const tried = async (save, ...what) => save(...what);
const saveOne = ([key, record]) =>
  tried(set, key, record).catch(() => set(key, bare(record))).catch(() => failed.add(key));

// In one transaction, so a tap is kept whole.
function saveBatch() {
  const batch = [...toSave];
  toSave.clear();
  const records = batch.filter(([, record]) => record);
  const gone = batch.filter(([, record]) => !record);
  return Promise.all([
    records.length > 0 && tried(setMany, records).catch(() => Promise.all(records.map(saveOne))),
    gone.length > 0 && tried(delMany, gone.map(([key]) => key)).catch(() => gone.forEach(([key]) => failed.add(key))),
  ]);
}

async function saveAll() {
  await null; // the whole tap first: a review queues its sets, choices and finished routines one by one
  while (toSave.size > 0) await saveBatch();
  saving = null;
}

function saveSoon() {
  if (toSave.size > 0) saving ??= saveAll();
  return saving ?? Promise.resolve();
}

function removeRecordOf(mutation) {
  const record = saved.get(mutation);
  if (!record) return;
  saved.delete(mutation);
  want(record.key, null);
}

// Bring the records up to date with the writes in memory: each new or changed one is saved, and one the server
// has accepted is removed. A write that is NOT in memory says nothing about its record. Called on every
// mutation-cache change and as the app is put away, with no throttle, so a set logged and the app
// swipe-killed a fraction of a second later is already durable. Resolves once it is on disk.
export function persistOutboxNow(queryClient, scope) {
  if (!idbAvailable) return undefined;
  failed.forEach((key) => toSave.set(key, wanted.get(key)));
  failed.clear();

  const changed = new Map();
  for (const mutation of waitingIn(queryClient)) {
    const { status, variables, isPaused, failureCount } = mutation.state;
    if (status === 'success') {
      removeRecordOf(mutation);
    } else if (status !== 'idle') { // idle has no variables yet
      const says = [variables, status, isPaused, failureCount > 0];
      const before = saved.get(mutation);
      if (!before || says.some((part, i) => part !== before.says[i])) {
        changed.set(mutation, { key: before?.key ?? recordPrefixFor(scope) + idOf(mutation), says });
      }
    }
  }
  if (changed.size > 0) {
    // In the order of the cache, as `changed` is.
    const records = dehydrate(queryClient, {
      shouldDehydrateQuery: () => false,
      shouldDehydrateMutation: (mutation) => changed.has(mutation),
    }).mutations;
    [...changed].forEach(([mutation, record], i) => {
      const { state } = records[i];
      saved.set(mutation, record);
      want(record.key, { ...records[i], state: { ...state, variables: { ...state.variables, writeId: idOf(mutation) } } });
    });
  }
  return saveSoon();
}

// A person took these back: a set deleted before it was sent, or changes discarded. The only way a write leaves
// without the server having it. Taking it out of the cache alone keeps its record, and it is back next time.
export function takeBack(queryClient, mutations) {
  mutations.forEach((mutation) => {
    removeRecordOf(mutation);
    queryClient.getMutationCache().remove(mutation);
  });
  if (idbAvailable) saveSoon();
}

/** Everything waiting that this page knows of: signing out, or "Discard all". */
export const takeBackEverything = (queryClient) => takeBack(queryClient, waitingIn(queryClient));

// The same login, now known more exactly (a device from before member logins learns its userId): what is
// waiting moves to the records that login will read.
export async function keepUnderThisLogin(queryClient, scope) {
  if (!idbAvailable) return;
  const prefix = recordPrefixFor(scope);
  const old = waitingIn(queryClient).filter((m) => saved.has(m) && !saved.get(m).key.startsWith(prefix));
  if (old.length === 0) return;
  const oldKeys = old.map((m) => saved.get(m).key);
  old.forEach((m) => saved.delete(m));
  await persistOutboxNow(queryClient, scope);
  if (failed.size === 0) await delMany(oldKeys).catch(() => {}); // left behind, it is only sent twice
}

// Subscribe the outbox to the mutation cache and to app-exit events. Returns a cleanup function.
// Deliberately does NOT capture accountId once at attach time (that would go stale the moment a
// different account logs in without a reload) -- persistOutboxNow re-reads the live pointer for each new
// write instead, unless a fixed scope is passed (tests only).
export function attachOutboxPersistence(queryClient, scope) {
  if (!idbAvailable) return () => {};
  const unsubscribe = queryClient.getMutationCache().subscribe(({ mutation, action }) => {
    if (mutation && isDurable(mutation)) {
      // ⚠️ A refused write (a 401, a 4xx) stays queued until it lands or somebody discards it. Left alone,
      // TanStack throws it away after its gcTime (5 minutes, or a day for a set).
      if (action?.type === 'error') {
        mutation.updateGcTime(Infinity);
        mutation.clearGcTimeout();
      }
      // Also one no longer in the cache: it was on its way when another login took over.
      if (mutation.state.status === 'success') removeRecordOf(mutation);
    }
    persistOutboxNow(queryClient, scope);
  });
  // The page may be going away: nothing waits its turn.
  const flush = () => {
    persistOutboxNow(queryClient, scope);
    if (toSave.size > 0) saveBatch();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', flush);
  return () => {
    unsubscribe();
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', flush);
  };
}

// The queue as one list, the way builds up to 2.5 kept it: [key, writes] for each one found.
//
// ⚠️ THE TOMBSTONE IS NOT HOUSEKEEPING -- it is what stops this migration handing one member
// another member's work. The per-account key is shared by everyone in a household, so without a
// bound, EVERY member signing in on a device that still has one would adopt whatever is in it.
//
// The bound is sound because of WHEN the fallback can fire: at migration time the only login that
// account has ever had on this device is the one that wrote those entries (member logins did not
// exist when they were written). So the first composite scope to look is necessarily their owner,
// and after that the tombstone makes the per-account key invisible to everyone else.
//
// If the tombstone write fails (private mode, quota), the fallback can run again -- at worst the
// same owner re-adopts their own already-adopted entries, because the list is deleted on adoption.
async function readOlderLists(scope) {
  const accountId = (scope ?? getOutboxScope())?.accountId;
  const places = [
    outboxKeyFor(scope),
    ...(accountId != null && !migrationDone(accountId) ? [`${OUTBOX_KEY_PREFIX}${accountId}`] : []),
    LEGACY_OUTBOX_KEY, // from before entries were scoped at all
  ];
  const lists = await getMany([...new Set(places)]);
  return [...new Set(places)].map((key, i) => [key, lists[i]?.mutations ?? []]).filter(([, writes]) => writes.length > 0);
}

// ⚠️ An older entry has no record of its own yet, so it is named by what it says: the same one each time. Closed
// before the list was removed, or with a tab of the older build still open, it is read again, and must be the
// same write again, not another. Not by its enqueueSeq, which can be given out twice.
const nameOfOlder = (m) => JSON.stringify([m.mutationKey, { ...m.state.variables, mayHaveBeenSent: undefined }]);

// Everything this login has waiting on this device, and the keys to remove once it is all in its own records.
async function readQueue(scope) {
  const accountId = (scope ?? getOutboxScope())?.accountId;
  const prefixes = [recordPrefixFor(scope)];
  // Saved before this device knew which login it had (keepUnderThisLogin), bounded by the same tombstone.
  if (accountId != null && !migrationDone(accountId)) prefixes.push(recordPrefixFor({ accountId }));
  const recordKeys = (await keys()).filter((key) => prefixes.some((prefix) => String(key).startsWith(prefix)));
  const olderLists = await readOlderLists(scope);
  const readable = (m) => Boolean(m?.state?.variables); // one that isn't never costs the others
  const older = olderLists
    .flatMap(([, writes]) => writes.filter(readable))
    .map((m) => ({ ...m, state: { ...m.state, variables: { writeId: nameOfOlder(m), ...m.state.variables } } }));
  const records = (await getMany(recordKeys)).filter(readable);
  return {
    writes: [...new Map([...older, ...records].map((m) => [m.state.variables.writeId, m])).values()],
    moved: [...olderLists.map(([key]) => key), ...recordKeys.filter((key) => !key.startsWith(prefixes[0]))],
  };
}

// Rehydrate queued writes into the mutation cache on app boot (or after login re-adopts an
// account -- see AuthContext's adoptOutboxAccount).
//
// CRITICAL: every write shares one TanStack mutation scope (OUTBOX_SCOPE_ID) so they replay one
// at a time -- but the order that guarantee actually enforces is REGISTRATION order into that
// scope (i.e. call order of hydrate()/`.mutate()`), not any timestamp. Restoring paused and
// not-paused writes as two separate batches (hydrate everything paused, THEN dispatch everything
// not-paused) used to register a later-enqueued-but-currently-paused write ahead of an
// earlier-enqueued-but-still-retrying one (lie-fi: a write stays not-paused since
// navigator.onLine is true) -- e.g. an exercise-create actively retrying under lie-fi would lose
// its scope slot to a log-set against it that happened to be paused at persist time, permanently
// wedging the log-set behind an exercise id that can never resolve, and since a retrying
// mutation's status never leaves 'pending', it never releases the scope for anything else either.
// One merged pass, sorted by `byEnqueueOrder` (outboxSequence.js's immutable, app-assigned
// `enqueueSeq`, stamped once into `variables` at first dispatch and never touched again), keeps
// registration order equal to true enqueue order regardless of which cohort each entry falls
// into, and -- unlike TanStack's own `submittedAt` -- stays correct across any number of reloads,
// since re-dispatching a write here never re-stamps its `enqueueSeq` (it's just data in
// `variables`, not framework mutation state).
//
// Per entry:
//  - PAUSED writes are restored via TanStack's own `hydrate`, then the caller resumes them with
//    `resumePausedMutations()` (see flushOutbox in queryClient.js) once connectivity is confirmed.
//  - Anything else (pending mid-retry, or terminal error at persist time) has no live retry to
//    resume -- hydrating it as inert history would leave it stuck forever with nothing to ever
//    continue it. Re-dispatch it fresh from its persisted variables instead. Safe because every
//    durable write is idempotent by design (a replay of one that already reached the server is a
//    no-op, not a duplicate). The dispatch is inlined here (mirroring queryClient.js's
//    enqueueOutboxWrite) rather than imported, to avoid a circular import between this file and
//    queryClient.js (which imports OUTBOX_SCOPE_ID from here). `m.state.variables` already
//    carries this write's original `enqueueSeq` (dehydrate/hydrate round-trips `variables`
//    intact), so this re-dispatch doesn't need to stamp one -- only a genuinely NEW write (via
//    dispatchDurableWrite/useDurableMutation) does that.
//
// Also seeds the app-wide enqueueSeq counter (seedOutboxSeq) to one past the highest seq found in
// this restored batch, before dispatching anything -- so a brand-new write made right after
// restore (the user taps "Log set" while a reload is still settling) can never be assigned a seq
// that collides with or sorts before an already-queued one.
//
// Both of the above assume there's a session to replay against. Boot runs BEFORE AuthContext has
// verified anything (this function is called from App.jsx's persist-provider onSuccess, a sibling
// of AuthProvider, not a descendant), so the only signal available this early is whether a token
// currently sits in storage (getAuthToken() -- see api/client.js). With none (freshly signed out,
// or a token an earlier 401 already cleared), NOTHING here may fire a network request: doing so
// would 401 with no Authorization header, and that 401 can itself tear down a session that a
// moment later *does* have a valid token (a write queued from a completely unrelated earlier
// failure landing right after a fresh login). So with no token, everything -- paused AND
// not-paused alike -- is hydrated as PAUSED instead of dispatched, still sorted by
// `byEnqueueOrder` so a later resume replays in true order too. That's a safe, well-tested state
// to sit in: flushOutbox()'s own resumePausedMutations() (also gated on a token, see
// queryClient.js) resumes it the moment a real session exists again, whether that's this same
// boot (a token was already present) or a later login.
//
// The hydrated state must set `status: 'pending'` alongside `isPaused: true`, not isPaused alone
// -- mirroring TanStack's own invariant that a paused mutation is always mid-retry (see the
// `pending` dispatch case in mutation.js, which sets both together). A terminal-errored write's
// persisted status is 'error'; forcing isPaused without also clearing status back to 'pending'
// left `status` disagreeing with `isPaused`, a state real TanStack code never produces itself.
// TanStack query-core >=5.102 stopped tolerating that: Mutation#continue() used to
// unconditionally re-execute a mutation with no live retryer, but now only does so when
// `state.status === 'pending'` -- so a hydrated-but-still-'error' mutation silently never
// resumes, permanently stranding the write. Setting status here keeps resume working regardless
// of that internal detail.
export async function restoreOutbox(queryClient, scope) {
  if (!idbAvailable) return;
  try {
    const { moved, accountId } = await readBackQueue(queryClient, scope);
    await persistOutboxNow(queryClient, scope);
    // Only now that every one of them has a record. A save that failed leaves the older copy for next time.
    if (failed.size === 0) {
      if (moved.length > 0) await delMany(moved);
      if (accountId != null) markMigrated(accountId);
    }
  } catch {
    // An unreadable outbox must never crash boot. Nothing is saved over it, so the next opening reads it.
  } finally {
    markRestored();
  }
}

// Once more after a storage error, rather than leave the writes for the next opening.
const readQueueTwice = (scope) => readQueue(scope).catch(async () => {
  await new Promise((resolve) => { setTimeout(resolve, 250); });
  return readQueue(scope);
});

async function readBackQueue(queryClient, scope) {
  let prefix;
  let queue;
  do { // again when another login took over meanwhile: these are not that login's
    prefix = recordPrefixFor(scope);
    queue = await readQueueTwice(scope);
  } while (prefix !== recordPrefixFor(scope));
  const { accountId, userId } = scope ?? getOutboxScope() ?? {};
  const result = { moved: queue.moved, accountId: userId == null ? null : accountId };

  // Never one that is here already (opening and a sign-in can both ask for the same queue), nor one that was
  // accepted or taken back while this was reading.
  const here = new Set(waitingIn(queryClient).map(idOf));
  const dehydrated = {
    mutations: queue.writes.filter(({ state: { variables: { writeId } } }) => !here.has(writeId) && wanted.get(prefix + writeId) !== null),
  };
  if (dehydrated.mutations.length === 0) return result;

  const maxSeq = dehydrated.mutations.reduce((max, m) => Math.max(max, m.state.variables?.enqueueSeq ?? 0), 0);
  seedOutboxSeq(maxSeq + 1);

  // A set create persisted mid-attempt (not paused) or after a failed one may already have reached
  // the server, and both restore paths below start it over with no record of that: a re-dispatch
  // gets a fresh failureCount, and the signed-out path forces isPaused. Stamped into `variables`
  // (which the dehydrate/hydrate round trip keeps, and the create's payload never reads) so
  // offlineSetEdits.js's deleteQueuedSet never "cancels" a create that could still land -- the
  // Remove-mid-save bug, restored-from-stale-state edition. Sticky across later reloads.
  const restored = dehydrated.mutations.map((m) =>
    m.mutationKey?.[0] === 'logSet' && (!m.state.isPaused || m.state.failureCount > 0)
      ? { ...m, state: { ...m.state, variables: { ...m.state.variables, mayHaveBeenSent: true } } }
      : m,
  );

  if (!getAuthToken()) {
    const asPaused = restored
      .slice()
      .sort(byEnqueueOrder)
      .map((m) => ({ ...m, state: { ...m.state, isPaused: true, status: 'pending' } }));
    hydrate(queryClient, { mutations: asPaused, queries: [] });
    return result;
  }

  const ordered = restored.slice().sort(byEnqueueOrder);

  ordered.forEach((m) => {
    if (m.state.isPaused) {
      hydrate(queryClient, { mutations: [m], queries: [] });
      return;
    }
    const observer = new MutationObserver(queryClient, {
      ...queryClient.getMutationDefaults(m.mutationKey),
      mutationKey: m.mutationKey,
    });
    observer.mutate(m.state.variables).catch(() => {});
  });
  return result;
}

// Test-only: undo the scope pointer, every migration tombstone, and what this page has read back,
// without touching IndexedDB.
export function __resetOutboxScopeForTests() {
  wanted.clear();
  failed.clear();
  whenRestored = new Promise((resolve) => { markRestored = resolve; });
  try {
    localStorage.removeItem(OUTBOX_SCOPE_KEY);
    localStorage.removeItem(LEGACY_OUTBOX_ACCOUNT_KEY);
    Object.keys(localStorage)
      .filter((k) => k.startsWith(MIGRATED_PREFIX))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}
