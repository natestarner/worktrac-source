import { get, set, del } from 'idb-keyval';
import { MutationObserver, dehydrate, hydrate } from '@tanstack/react-query';
import { getAuthToken } from '../api/client';
import { byEnqueueOrder, seedOutboxSeq } from './outboxSequence';

// The durable write outbox: every not-yet-synced (outbox-scoped) mutation, persisted to its OWN
// IndexedDB key -- deliberately separate from the query cache's persister.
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

const OUTBOX_KEY_PREFIX = 'worktrac-outbox:';
// Pre-per-account single global key, from before outbox entries were scoped per account.
const LEGACY_OUTBOX_KEY = 'worktrac-outbox';
// Which LOGIN's queued writes currently live in the in-memory mutation cache, so persist/restore
// know which IndexedDB key to use without threading identity through every mutation dispatch site.
// Kept in localStorage (synchronous, so it's already known at boot before any React context
// mounts) and kept current by AuthContext at every real login/boot/token-refresh -- see
// `adoptOutboxScope` there. Deliberately NOT cleared on a 401 (the queued writes still belong to
// whoever's session just expired, and must survive until they log back in); only an explicit
// logout's full discard touches it (see clearOutbox).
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
// most ONCE per account per device. See readOutboxKey for why that bound is load-bearing.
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
    // here is what lets readOutboxKey find them.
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
    // Losing the tombstone only means the fallback may run again -- see readOutboxKey's note on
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
  // A scope with no userId is a pre-member-logins device mid-upgrade; it keeps writing to the
  // per-account key until the next /me supplies a userId, which is exactly the state readOutboxKey
  // then migrates.
  return resolved.userId == null
    ? `${OUTBOX_KEY_PREFIX}${resolved.accountId}`
    : `${OUTBOX_KEY_PREFIX}${resolved.accountId}:${resolved.userId}`;
}

function dehydrateOutbox(queryClient) {
  return dehydrate(queryClient, {
    shouldDehydrateQuery: () => false,
    // Persist every outbox-scoped write that hasn't yet succeeded -- paused (offline), pending
    // (actively retrying against a flaky server), or error (exhausted retries / a definitive 4xx
    // like a stale session) all count. Only a mutation that has actually synced is safe to drop.
    shouldDehydrateMutation: (mutation) =>
      // An idle one is a moment from being sent and holds nothing yet: read back, it could never be.
      mutation.options.scope?.id === OUTBOX_SCOPE_ID && !['success', 'idle'].includes(mutation.state.status),
  });
}

// The key the live mutation cache has actually been reconciled with -- set when we write that key,
// and when restoreOutbox reads it (reading IS the reconciliation). Null until the first of those.
//
// It exists to answer one question: is an EMPTY cache evidence that this key's queue is empty, or
// merely evidence that we have not loaded it yet? See persistOutboxNow.
let reconciledKey = null;

// Resolves once this page has read back what an earlier one left queued (or found that it can't).
let markRestored;
let whenRestored = new Promise((resolve) => { markRestored = resolve; });

// ⚠️ For a write nobody tapped, made while the page is still starting. Until the queue is read back, the
// cache holds only the new write, and persistOutboxNow would save that OVER the queue on disk: every
// set waiting there is gone, with no message. Such a write waits for this first (WatchSync.jsx).
export const outboxRestored = () => whenRestored;

// ⚠️ From the app opening, or another login taking over, until that login's own queue is read back, the
// list on disk is the only copy of it: nothing is saved over it (offline review, 2026-12-27: a Watch set
// at opening, saved screens that couldn't be read, and two members with two sets waiting each all lost
// one). A write made meanwhile is held in memory, and restoreOutbox saves it with the older ones.
let restoring = false;
let opened = false;

/** The app is opening: restoreOutbox follows. Only the first time, so a second mount can't stop saving. */
export function awaitOutboxRestore() {
  if (!opened) restoring = true;
}

/** Another login takes over: call before the last one's writes leave the cache. restoreOutbox follows. */
export function awaitNextLoginsOutbox() {
  restoring = true;
}

// ⚠️ One save at a time, and only the newest list waits for it. Every step of every write saves the whole list,
// so a review's "Save all" for two people asked for seventeen saves in a row, and closing Huddle before they
// had all been through kept the first one: one set, with the others and the choices gone for good.
const toSave = new Map(); // key -> its newest list, null to clear it
let saving = null;

function saveKey(key) {
  const list = toSave.get(key);
  toSave.delete(key);
  return (list ? set(key, list) : del(key)).catch(() => {});
}

async function saveAll() {
  await null; // the whole tap first: a review queues its sets, choices and finished routines one by one
  while (toSave.size > 0) await Promise.all([...toSave.keys()].map(saveKey));
  saving = null;
}

function saveSoon(key, list) {
  toSave.set(key, list);
  saving ??= saveAll();
  return saving;
}

// Write the current queued writes to disk immediately. Called eagerly on every mutation-cache
// change AND on pagehide/visibilitychange (hardening #6) -- no throttle, so a set logged and the app
// swipe-killed a fraction of a second later is already durable. Resolves once it is on disk.
export function persistOutboxNow(queryClient, scope) {
  if (!idbAvailable || restoring) return undefined;
  const dehydrated = dehydrateOutbox(queryClient);
  const key = outboxKeyFor(scope);
  if (dehydrated.mutations.length > 0) {
    reconciledKey = key;
    return saveSoon(key, dehydrated);
  }

  // ⚠️ AN EMPTY CACHE IS ONLY EVIDENCE ABOUT A KEY WE HAVE ALREADY LOADED.
  //
  // adoptOutboxScope flips the scope pointer to the INCOMING login and only then evicts the
  // outgoing login's mutations -- deliberately, because evicting first would persist "empty"
  // against the OUTGOING key and delete work that is still perfectly good. But the eviction fires
  // this subscription, the cache is momentarily empty, and the pointer already names the new
  // login, so without this guard the branch below deleted the INCOMING login's own queued writes
  // -- the ones restoreOutbox was about to hand back to them, a beat later.
  //
  // Two members of one household on one device hit that every time both had work queued: the
  // second one to sign in destroyed the first one's. Silent, and on the return trip, so it looked
  // like the work had never been saved at all. Proven in member-device-handoff.spec.ts, which fails
  // on the assertion that the returning member still has their queued write.
  //
  // A suspend-during-handover flag cannot do this job: the mutation cache notifies through
  // notifyManager's setTimeout(0) scheduler, so the callback lands after any window the caller
  // could hold open. The question has to be answered from the event itself, and this is it.
  //
  // Skipping a delete is the safe direction. The key still holds exactly the writes the next
  // restore will load -- current, not stale -- and a replayed write is idempotency-keyed anyway.
  // Deleting is the unrecoverable direction, so it happens only where the cache genuinely speaks
  // for the key.
  if (key !== reconciledKey) return undefined;

  // Nothing queued -> clear the key so a stale outbox can't be replayed later.
  return saveSoon(key, null);
}

// Subscribe the outbox to the mutation cache and to app-exit events. Returns a cleanup function.
// Deliberately does NOT capture accountId once at attach time (that would go stale the moment a
// different account logs in without a reload) -- persistOutboxNow re-reads the live pointer on
// every single event instead, unless a fixed accountId override is passed (tests only).
export function attachOutboxPersistence(queryClient, scope) {
  if (!idbAvailable) return () => {};
  const unsubscribe = queryClient.getMutationCache().subscribe(({ mutation, action }) => {
    // ⚠️ A refused write (a 401, a 4xx) stays queued until it lands or somebody discards it. Left alone,
    // TanStack throws it away after its gcTime (5 minutes, or a day for a set), here and so on disk.
    if (action?.type === 'error' && mutation.options.scope?.id === OUTBOX_SCOPE_ID) {
      mutation.updateGcTime(Infinity);
      mutation.clearGcTimeout();
    }
    persistOutboxNow(queryClient, scope);
  });
  // The page may be going away: nothing waits its turn.
  const flush = () => {
    persistOutboxNow(queryClient, scope);
    [...toSave.keys()].forEach(saveKey);
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', flush);
  return () => {
    unsubscribe();
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', flush);
  };
}

// Reads this login's queued writes, adopting an older key shape if its own is empty.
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
// same owner re-adopts their own already-adopted entries, because the key is deleted on adoption.
async function readOutboxKey(key, scope) {
  await saving; // so what was just queued is in what is read
  const dehydrated = await get(key);
  if (dehydrated?.mutations?.length) return dehydrated;

  const accountId = scope?.accountId ?? getOutboxScope()?.accountId;

  // Per-account key -> composite key. Once only, per account, per device.
  if (accountId != null && !migrationDone(accountId)) {
    const perAccountKey = `${OUTBOX_KEY_PREFIX}${accountId}`;
    if (perAccountKey !== key) {
      const perAccount = await get(perAccountKey);
      markMigrated(accountId);
      if (perAccount?.mutations?.length) {
        // Both swallowed: the adoption is best-effort, and the entries are RETURNED below
        // regardless. A failed copy means this restore still replays them and the next one tries
        // the adoption again; a failed delete means the old key lingers harmlessly behind the
        // tombstone. Neither can lose a write, which is the only outcome that would matter.
        await set(key, perAccount).catch(() => {});
        await del(perAccountKey).catch(() => {});
        return perAccount;
      }
    }
  }

  // Pre-per-account global key, from before outbox entries were scoped at all.
  const legacy = await get(LEGACY_OUTBOX_KEY);
  if (legacy?.mutations?.length) {
    await set(key, legacy).catch(() => {});
    await del(LEGACY_OUTBOX_KEY).catch(() => {});
    return legacy;
  }
  return null;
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
  // They go into the cache one by one, and each was saved as if it were the whole queue: Huddle closed
  // again within that moment kept only the first few.
  restoring = true;
  try {
    await readBackQueue(queryClient, scope);
  } finally {
    opened = true;
    restoring = false;
    persistOutboxNow(queryClient, scope); // with anything made while the list was being read
    markRestored();
  }
}

// Once more after a storage error: with the list unread, the next write is saved over it.
const readOutboxKeyTwice = (key, scope) => readOutboxKey(key, scope).catch(async () => {
  await new Promise((resolve) => { setTimeout(resolve, 250); });
  return readOutboxKey(key, scope);
});

// ⚠️ The whole write, never its enqueueSeq alone. The counter is in localStorage, which can be cleared while the
// queue survives: a new set then has an old one's number, and the old one was dropped as already here. A write
// read as different when it isn't is only sent twice, which every one of them allows.
const sameWriteKey = (m) => JSON.stringify([m.mutationKey ?? m.options?.mutationKey, { ...m.state.variables, mayHaveBeenSent: undefined }]);

async function readBackQueue(queryClient, scope) {
  if (!idbAvailable) return;
  try {
    let key;
    let dehydrated;
    do { // again when another login took over meanwhile: these are not that login's
      key = outboxKeyFor(scope);
      dehydrated = await readOutboxKeyTwice(key, scope);
    } while (key !== outboxKeyFor(scope));
    // Read or not, the cache now speaks for this key -- an empty result means the queue really is
    // empty, which is exactly what persistOutboxNow needs to know before it may delete anything.
    // Set BEFORE the early return so the empty case counts too.
    reconciledKey = key;
    // Never one that is here already: opening and a sign-in can both ask for the same queue.
    const here = new Set(queryClient.getMutationCache().getAll().map(sameWriteKey));
    if (dehydrated?.mutations) dehydrated.mutations = dehydrated.mutations.filter((m) => !here.has(sameWriteKey(m)));
    if (!dehydrated?.mutations?.length) return;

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
      return;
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
  } catch {
    // A corrupt/unreadable outbox must never crash boot; the durable store is best-effort.
  }
}

export function clearOutbox(scope) {
  if (!idbAvailable) return Promise.resolve();
  return saveSoon(outboxKeyFor(scope), null);
}

// Test-only: undo the scope pointer, every migration tombstone, and what this page has read back,
// without touching IndexedDB.
export function __resetOutboxScopeForTests() {
  reconciledKey = null;
  restoring = false;
  opened = false;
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
