import { leaveAccountPages } from './accountPages';
import { Page, Request, expect } from '@playwright/test';
import { API_ONLY } from './faults';
import { openAppSetting, setSwitch } from './appSettings';

// Hard offline (navigator.onLine flips false) -- what `context.setOffline` drives. Distinct from
// the manual pin (see pinOfflineViaBanner below): both end up in the same elected-offline mode via
// onlineManager, but hard-offline is what a real lost connection looks like, while the pin is the
// user's own "Go offline" choice made from the connection-trouble banner.
export async function goHardOffline(page: Page) {
  await page.context().setOffline(true);
}

export async function goOnline(page: Page) {
  await page.context().setOffline(false);
}

// `setOffline` does NOT survive into a document created after it -- use this when a spec reloads
// while offline.
//
// Measured on 2026-08-14 by probing both sides of one reload (Chromium 3.x, Playwright 1.5x):
//
//   live document, right after setOffline(true):  navigator.onLine === false, 'offline' event fired
//   document created by the reload that follows:  navigator.onLine === true, NO event, forever
//
// CDP's Network.emulateNetworkConditions flips the renderer's network state and fires the
// transition on documents that already exist. A document created afterwards starts life reading
// `true`, and because nothing transitioned there is no event to correct it -- so the app boots
// believing it is online while every request genuinely fails. That is lie-fi, not hard offline: a
// real device that is genuinely offline reports `false` at document creation, which is what
// offlineMode.js's applyPersistedPin() seeds onlineManager from.
//
// So this is compensating for a harness gap, NOT relaxing the assertion. `setOffline` still makes
// the requests genuinely fail; this only restores the one fact the emulation drops, so the app's
// real cold-boot path (applyPersistedPin -> onlineManager -> OfflineBanner) is what gets exercised.
// Without it, offline-durability's cold-boot spec was asserting the offline banner while the app
// was correctly rendering the lie-fi banner -- and it was misfiled for four days as a rotted test.
// See docs/incidents/2026-08-14-cold-boot-offline-spec-measured-liefi.md.
//
// Applies to every LATER navigation on this page, so call it after the online setup phase. There is
// no removing it once added, so a spec that reconnects and reloads AGAIN would keep reading
// `false` -- which is why the other three specs in offline-durability.spec.ts deliberately do not
// use it. Their reloads therefore land in lie-fi rather than hard offline; that is fine for what
// they assert (durable-outbox survival, ended-workout suppression, no permanent deadlock), none of
// which is a claim about the connectivity signal. Don't add it to them without re-checking their
// reconnect halves.
export async function keepHardOfflineAcrossReload(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true });
  });
}

// OfflineBanner's no-queued-writes offline message (see OfflineBanner.jsx). Present whenever
// `!online && queued === 0`.
export function offlineSavedLocallyBanner(page: Page) {
  return page.getByText('Saved on this device', { exact: true });
}

// The bar's "N waiting" button, whatever N is: hidden once nothing is queued. By role, because the words
// "waiting to sync" are its accessible name and not text on the screen.
export function anyChangesWaiting(page: Page) {
  return page.getByRole('button', { name: /^\d+ changes? waiting to sync$/i });
}

// ConnectionTroubleBanner -- the "lie-fi" signal: navigator.onLine still true, but
// reachabilityMonitor has seen enough consecutive request failures to suspect a dead connection.
export function troubleBanner(page: Page) {
  return page.getByText('Having trouble connecting', { exact: true });
}

export function goOfflineButton(page: Page) {
  return page.getByRole('button', { name: 'Go offline' });
}

export async function pinOfflineViaBanner(page: Page) {
  await goOfflineButton(page).click();
}

// The OTHER way into the manual pin: the App Settings toggle, which calls pinOffline()/
// unpinOffline() directly. Unlike the banner path it needs no lie-fi to appear first and no
// reachability probe to leave, so it is the deterministic way for a harness to arrange the pinned
// state -- pinOfflineViaBanner above stays the way to test the banner's own path.
//
// Note the asymmetry this exposes, and don't "fix" it: the banner's "Go back online" gates on
// probeReachability() while this toggle does not. That gap is exactly what hid
// docs/incidents/2026-07-28-offline-banner-go-back-online.md for so long -- the Settings toggle
// always worked, so the bug only ever showed on one of the two paths.
export async function pinOfflineViaSettings(page: Page) {
  await openAppSetting(page, 'Offline mode');
  await setSwitch(page, 'Offline mode', true);
  await leaveAccountPages(page);
}

export async function unpinOfflineViaSettings(page: Page) {
  await openAppSetting(page, 'Offline mode');
  await setSwitch(page, 'Offline mode', false);
  await leaveAccountPages(page);
}

export function goBackOnlineButton(page: Page) {
  return page.getByRole('button', { name: 'Go back online' });
}

// Waits until the query cache has actually been WRITTEN to IndexedDB, for a spec that is about
// to reload and read it back.
//
// Needed because persistQueryClient's write is THROTTLED AT 1s (resilience.md, axis C:
// "anything changed inside that window was never written"). That is correct product behaviour --
// the app is not supposed to write on every cache change -- but it means a spec that logs
// something and reloads immediately boots from a snapshot taken before it existed, then fails
// asserting that the thing it just did is missing.
//
// waitForOutboxDrain does NOT cover this. It answers "did the write reach the server", which is
// a different question and is usually already true by the time it is asked.
//
// Polled rather than slept, because the throttle is a floor and not a schedule: under load the
// write lands later than 1s, and a magic number sized for a quiet machine is exactly the kind of
// thing that only goes red in CI.
export async function waitForQueryCachePersist(page: Page, mustContain: string) {
  await expect
    .poll(
      async () =>
        await page.evaluate(
          (needle) =>
            new Promise<boolean>((resolve) => {
              const open = indexedDB.open('keyval-store');
              open.onerror = () => resolve(false);
              open.onsuccess = () => {
                try {
                  const store = open.result.transaction('keyval', 'readonly').objectStore('keyval');
                  const get = store.get('worktrac-query-cache');
                  get.onerror = () => resolve(false);
                  // The blob is already a JSON STRING; JSON.stringify-ing it again escapes
                  // every quote, so a needle like '"history"' would never match.
                  get.onsuccess = () => {
                    const raw =
                      typeof get.result === 'string' ? get.result : JSON.stringify(get.result ?? '');
                    resolve(raw.includes(needle));
                  };
                } catch {
                  resolve(false);
                }
              };
            }),
          mustContain,
        ),
      { timeout: 15000 },
    )
    .toBe(true);
}

// Returns once the pin is actually off. "Go back online" unpins only after its reachability probe
// answers (up to 5s, lib/reachabilityProbe.js), so returning straight after the click let a parity
// spec's afterReconnect reload kill the probe mid-flight on lower: the app came back still pinned
// and Save routine was refused offline (parity-routine-builder [pinned-offline], lower run
// 50715936536, Duet loop 3 S7). A probe that said "not reachable" is clicked again.
export async function unpinOfflineViaBanner(page: Page) {
  await expect(async () => {
    if (await goBackOnlineButton(page).isVisible()) await goBackOnlineButton(page).click();
    await expect(goBackOnlineButton(page)).toBeHidden({ timeout: 8_000 });
  }).toPass({ timeout: 40_000 });
}

// The offline banner's "Signal's back" -- shown only while pinned, once the recovery
// heartbeat confirms the server is reachable again. Never auto-resumes; the user taps Go back online.
export function recoveryPrompt(page: Page) {
  return page.getByText('Signal’s back', { exact: true });
}

// Waits until exactly `count` queued writes are on the device, each in a record of its own
// (frontend/src/lib/outboxPersistence.js). Saving is asynchronous, so this, not the banner, is what says a
// reload, or the next page, will find them.
export async function waitForOutboxPersist(page: Page, count: number) {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const open = indexedDB.open('keyval-store');
              open.onerror = () => resolve(-1);
              open.onsuccess = () => {
                try {
                  const keys = open.result.transaction('keyval', 'readonly').objectStore('keyval').getAllKeys();
                  keys.onsuccess = () =>
                    resolve(keys.result.filter((key) => String(key).startsWith('worktrac-write:')).length);
                  keys.onerror = () => resolve(-1);
                } catch {
                  resolve(-1);
                }
              };
            }),
        ),
      { timeout: 15000 },
    )
    .toBe(count);
}

export function outboxCountText(page: Page, n: number) {
  // By its name: the bar shows only "1 waiting".
  return page.getByRole('button', { name: n === 1 ? '1 change waiting to sync' : `${n} changes waiting to sync`, exact: true });
}

// "Every queued write has actually reached the server" -- and the banner count alone is NOT that
// gate.
//
// useOutboxCount deliberately stops counting a write the moment it becomes a plain in-flight first
// attempt (pending, not paused, failureCount 0), so a fast online write doesn't flash the banner.
// That also means the count drops the instant resumePausedMutations() un-pauses a queued write --
// well before the request completes. A reload straight afterwards lands with the write still in the
// durable outbox, so whatever renders next came from restoreOutbox's replay rather than from server
// truth. Three of the four parity modes were passing that way, which is why
// docs/incidents/2026-08-12-provisional-live-session-restored-as-fresh.md showed up only in lie-fi
// -- the one mode whose write has failureCount > 0 and so stays counted until it genuinely succeeds.
//
// This helper used to pair that count with "Saving..." on the theory that the per-row state is
// exactly the first-in-flight-attempt signal the count omits. **It is not.** "Saving..." renders
// only for an optimistic LOG_SET row -- ExerciseDetail gates it on `set.optimistic` and derives it
// from `logSetMutationKey` alone -- so an in-flight EDIT_SET, DELETE_SET, note, favorite or
// end-workout is invisible to BOTH signals. That hole is what let a corrected offline set be
// asserted while its PATCH was still on the wire, and it is why the resulting red was misread as
// server-side data loss (docs/incidents/2026-07-30-editing-queued-offline-set.md, follow-up).
//
// So the remaining condition is MEASURED rather than inferred: no backend WRITE in flight, and
// none started for a short quiet window (writes only -- see trackApiRequests for why reads are
// excluded). The two halves are complementary, not redundant -- a
// write that is paused, retrying or mid-backoff makes no request at all and is caught by the count
// above; a write on the wire makes no UI mark and is caught here. The quiet window also spans the
// microtask gap between one serial outbox write finishing and the next being un-paused behind it,
// which a bare `inFlight === 0` check would read as "drained".
//
// Do NOT "fix" useOutboxCount instead: its exclusion is deliberate product behaviour (see that
// hook's header comment). The logout guard, which genuinely needs the honest answer rather than
// the display one, uses getUnsyncedWriteCount for exactly that reason.
const API_QUIET_MS = 400;

export async function waitForOutboxDrain(page: Page, timeout = 15000) {
  // Attached BEFORE the assertions below, deliberately: the last queued write issues its request in
  // the same turn the banner's count drops to zero, so a tracker started afterwards can miss the
  // very request this helper exists to wait for.
  const api = writesOf.get(page) ?? trackApiRequests(page);
  // Every call waits out one quiet window of its own, for a write sent just after it starts.
  const startedAt = Date.now();
  try {
    // The banner's count button only, never page text: the Help page's offline section quotes "3
    // changes waiting to sync" as an example and Contact Us lists "Changes waiting to sync" in its
    // diagnostics, so a page-wide match on a spec that ends on either screen waited on prose that
    // never hides (the onboarding tour's hard-offline mode, ~1 run in 6).
    // Looked at again once quiet: the banner says nothing about a first write on its first try, and one that
    // fails is quiet while it waits to retry. Only then is it, and everything behind it, counted.
    do {
      await expect(anyChangesWaiting(page)).toBeHidden({ timeout });
      await expect(savingRow(page)).toBeHidden({ timeout });
      await expect
        .poll(() => Math.min(api.quietForMs(), Date.now() - startedAt), {
          timeout,
          message: 'API traffic never went quiet -- a durable write is probably still in flight',
        })
        .toBeGreaterThanOrEqual(API_QUIET_MS);
    } while (await anyChangesWaiting(page).isVisible());
  } finally {
    if (!writesOf.has(page)) api.stop();
  }
}

// Called as a page signs up or in (auth.ts), so before its first tap. A write already on the wire when
// waitForOutboxDrain starts is one it never saw begin, so an answer slower than the quiet window passed for
// "drained" and the server was read too early (saved-numbers.spec.ts, five times in one lower run, 2026-12-27; a
// slow delete, 2026-12-29). Watched from the start, no write is missed.
const writesOf = new WeakMap<Page, ReturnType<typeof trackApiRequests>>();

export function watchWrites(page: Page) {
  if (!writesOf.has(page)) writesOf.set(page, trackApiRequests(page));
}

// Counts in-flight WRITES to the backend. Two filters, both load-bearing:
//
//   - API_ONLY, reused from faults.ts rather than re-written: in dev, Vite serves unbundled source
//     whose paths also contain "/api/" (e.g. /src/api/queryKeys.js), and that regex is anchored to
//     the segment right after the origin precisely so those don't match.
//   - Non-GET/HEAD. The outbox only ever issues POST/PUT/PATCH/DELETE, so reads are irrelevant to
//     "has the outbox drained" -- and waiting on them is actively harmful: reconnecting fires
//     offlineCacheWarm's prefetch fan-out across every household member, so an all-requests filter
//     made this helper wait out the entire warm on every call. Measured: it roughly doubled the
//     suite's wall-clock, which in turn made the known load-dependent Vite death far likelier
//     (two runs in a row died mid-suite; see .claude/rules/e2e-tests.md).
function trackApiRequests(page: Page) {
  const inFlight = new Set<Request>();
  let lastActivity = Date.now();
  const isApi = (request: Request) =>
    API_ONLY.test(request.url()) && request.method() !== 'GET' && request.method() !== 'HEAD';
  const onRequest = (request: Request) => {
    // A page being left (a reload, a sign-out) takes its requests with it, and one a test holds or slows then
    // never finishes and never fails. The next page sends its own.
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      inFlight.clear();
      lastActivity = Date.now();
    }
    if (!isApi(request)) return;
    inFlight.add(request);
    lastActivity = Date.now();
  };
  // Both terminal events, so an aborted request (every lie-fi and hard-offline attempt) releases
  // its slot instead of pinning the counter above zero until the timeout.
  const onDone = (request: Request) => {
    if (!isApi(request)) return;
    inFlight.delete(request);
    lastActivity = Date.now();
  };
  page.on('request', onRequest);
  page.on('requestfinished', onDone);
  page.on('requestfailed', onDone);
  return {
    // 0 while anything is outstanding, otherwise how long the backend has been silent.
    quietForMs: () => (inFlight.size > 0 ? 0 : Date.now() - lastActivity),
    stop: () => {
      page.off('request', onRequest);
      page.off('requestfinished', onDone);
      page.off('requestfailed', onDone);
    },
  };
}

// The per-row state shown while a logged set is unsynced (paused, retrying, or mid-backoff) --
// see ExerciseDetail.jsx. Covers BOTH the offline and intermittent-error cases; there is no
// separate "will sync" wording anymore, only this.
//
// EXACT, not /Saving/. The routine builder's offline toast reads "Saving a routine needs a
// connection.", so the loose pattern matches two unrelated things -- and since waitForOutboxDrain
// now uses this on behalf of every spec that drains, a substring match would turn any future
// offline-routine test into a strict-mode violation in a helper it never knowingly called.
// The row renders `Saving&hellip;`, i.e. a real ellipsis character.
export function savingRow(page: Page) {
  return page.getByText('Saving…', { exact: true });
}
