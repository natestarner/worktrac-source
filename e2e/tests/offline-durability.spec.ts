import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addOwnExercise, dismissPrCelebration, pickExercise, tapLogSet, logSetButton, workoutBar } from './support/exercises';
import { API_ONLY, failNetwork } from './support/faults';
import { anyChangesWaiting, keepHardOfflineAcrossReload, offlineSavedLocallyBanner, outboxCountText, waitForQueryCachePersist } from './support/offline';
import { LEGACY_MARKER_WORKOUT, rewritePersistedHistoryAsOldFormat, watchSync } from './support/historyConvergence';

// Mode 3 durability: a cold app-shell load with no network at all, and a queued write surviving a
// full page reload while still offline. Both depend on the production service worker precaching
// the app shell (disabled in `vite dev` -- see frontend/vite.config.js), so this spec runs ONLY via
// `npm run test:pwa` (playwright.pwa.config.ts) against a preview build, never the fast default
// project (see playwright.config.ts's testIgnore).

// Through the screens: these tests need the service worker installed, and it installs in the time that
// takes. Signed up over the API, 4 of the 7 reloaded before the worker was there and never got one.
const INSTALLED = { throughScreens: true };

test.describe('Offline mode — durability across reload and cold boot (PWA/preview only)', () => {
  test('cold-loads from cache and boots the saved session while fully offline', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jordan', INSTALLED);
    await expect(page).toHaveURL(/\/app\/log/);

    // Let the service worker install and take control (registerType:'prompt' claims clients on the
    // next load), so the precached shell is available to serve the offline navigation below.
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 20000 });

    // Fully offline cold load: the SW serves index.html + assets from cache, /me fails, and the app
    // boots the saved session from the identity snapshot instead of bouncing to /login.
    await page.context().setOffline(true);
    // setOffline alone does not survive into the document the reload creates -- see the helper.
    // Without this the reload lands in lie-fi (browser claims online, nothing reachable) rather
    // than the hard-offline cold boot this spec is about.
    await keepHardOfflineAcrossReload(page);
    await page.reload();

    await expect(page).toHaveURL(/\/app\/log/);
    await expect(offlineSavedLocallyBanner(page)).toBeVisible();
    // The person from the snapshot renders -- proof we booted an authenticated session offline.
    await expect(page.locator('.person-pill-scroll').getByRole('button', { name: /Jordan/ })).toBeVisible();

    await page.context().setOffline(false);
  });

  // The History sync's upgrade path (resilience.md axis D), in its hardest form: a device whose
  // persisted History was written by a build from BEFORE the sync, cold-booting with no network at
  // all. The old flat format must still render -- it is all the device has -- and the first sync
  // once back online must replace it wholesale. history-sync.spec.ts covers the same path under
  // lie-fi on the dev server; only this config has the service worker a no-network boot needs.
  // Not vacuous: the old-format copy carries a workout the server has never heard of.
  test('History cached before the month sync renders on a fully offline cold boot, then is replaced', async ({ page, request }) => {
    const sync = await watchSync(page);
    await registerHousehold(page, request, 'Morgan', INSTALLED);
    await pickExercise(page, 'Barbell Bench Press');
    const mark = await sync.mark();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await page.getByRole('link', { name: 'History' }).click();
    await expect(page.locator('#main-content').getByText('Barbell Bench Press').first()).toBeVisible();
    // The History holding the set, not the registration sync's copy from before it -- the rewrite
    // below flattens whatever is on disk (history-sync.spec.ts hit exactly this on lower).
    await sync.persistedSince(mark);

    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 20000 });
    await waitForQueryCachePersist(page, '"fullSyncedAt"');

    // Offline first, so nothing can fetch and persist over the rewrite.
    await page.context().setOffline(true);
    await keepHardOfflineAcrossReload(page);
    await rewritePersistedHistoryAsOldFormat(page, LEGACY_MARKER_WORKOUT);
    await page.reload();

    await expect(offlineSavedLocallyBanner(page)).toBeVisible();
    await page.getByRole('link', { name: 'History' }).click();
    await expect(page.getByText('Legacy Marker Press')).toBeVisible();
    await expect(page.locator('#main-content').getByText('Barbell Bench Press').first()).toBeVisible();

    // Back online, in a fresh page (this one reports navigator.onLine === false for good). It restores
    // the same old-format copy, which has no fingerprints to offer, so its first sync gets everything.
    const context = page.context();
    await page.close();
    await context.setOffline(false);
    const fresh = await context.newPage();
    await fresh.goto('/app/history');
    await expect(fresh.getByText('Barbell Bench Press').first()).toBeVisible();
    await expect(fresh.getByText('Legacy Marker Press')).toHaveCount(0);
  });

  test('the handbook cold-loads with no network, which is why it is a route and not a marketing link', async ({ page, request }) => {
    await registerHousehold(page, request, 'Ferreira', INSTALLED);
    await expect(page).toHaveURL(/\/app\/log/);

    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 20000 });

    // Land ON the handbook, then cold-boot the app there with no network at all. This is the
    // claim that decided the whole design: huddle.fitness is a separate origin with no service
    // worker, so a help page hosted there is a dead tap in a basement. As a route it rides the
    // precached shell like every other tab -- and because it is eagerly imported rather than
    // lazy, there is no chunk fetch that could fail here either.
    // A plain relative goto against the config's baseURL. An earlier cut derived this from
    // page.url() with a regex, which silently no-ops (leaving you on /app/log, where the handbook
    // heading does not exist) any time the current URL isn't the shape the pattern assumed.
    await page.goto('/app/help');
    await expect(page.getByRole('heading', { name: 'Huddle Handbook' })).toBeVisible();

    await page.context().setOffline(true);
    await keepHardOfflineAcrossReload(page);
    await page.reload();

    await expect(page).toHaveURL(/\/app\/help/);
    await expect(page.getByRole('heading', { name: 'Huddle Handbook' })).toBeVisible();
    // Content from the far end of the page, proving the whole document came from cache rather
    // than just the shell painting an empty route.
    await expect(page.getByRole('heading', { name: 'Losing the connection' })).toBeVisible();

    await page.context().setOffline(false);
  });

  // Exercise search's drawings are cached as they are seen, not precached (vite.config.js,
  // runtimeCaching; resilience.md's register says why). So after a cold boot with no network at all,
  // a picture this device has shown still draws, and one it has never shown is the dumbbell
  // placeholder -- never a broken image. Only this config has the worker that does the keeping.
  test('exercise search keeps the pictures it has shown for a cold boot with no network', async ({ page, request }) => {
    await registerHousehold(page, request, 'Okonkwo', INSTALLED);
    await expect(page).toHaveURL(/\/app\/log/);

    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 20000 });

    // Show one picture while online and under the worker's control, so the worker keeps it.
    const screen = page.getByRole('region', { name: 'Exercise search' });
    await page.getByRole('button', { name: 'Search all exercises', exact: true }).click();
    await screen.getByPlaceholder('Search all exercises').fill('Barbell Bench Press');
    const benchThumb = screen.getByRole('button', { name: 'Barbell Bench Press', exact: true }).locator('.exercise-thumb');
    await expect
      .poll(() => benchThumb.locator('img').evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth))
      .toBeGreaterThan(0);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const cache = await caches.open('exercise-images');
          return (await cache.keys()).some((r) => r.url.endsWith('/exercise-images/barbell-bench-press.webp'));
        }),
      )
      .toBe(true);
    // The persisted catalog must carry the keys the offline search will need.
    await waitForQueryCachePersist(page, 'zottman-curl');

    await page.context().setOffline(true);
    await keepHardOfflineAcrossReload(page);
    await page.reload();
    await expect(offlineSavedLocallyBanner(page)).toBeVisible();

    await page.getByRole('button', { name: 'Search all exercises', exact: true }).click();
    await screen.getByPlaceholder('Search all exercises').fill('Barbell Bench Press');
    await expect(benchThumb).toHaveAttribute('data-thumb', 'image');
    await expect
      .poll(() => benchThumb.locator('img').evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth))
      .toBeGreaterThan(0);

    // Never shown on this device: the placeholder, and the row still works as a row.
    await screen.getByPlaceholder('Search all exercises').fill('Zottman Curl');
    const zottman = screen.getByRole('button', { name: 'Zottman Curl', exact: true });
    await expect(zottman.locator('.exercise-thumb')).toHaveAttribute('data-thumb', 'placeholder');
    await expect(zottman.locator('.exercise-thumb img')).toHaveCount(0);

    await page.context().setOffline(false);
  });

  test('a queued set survives a reload while still offline, then syncs on reconnect', async ({ page, request }) => {
    await registerHousehold(page, request, 'Morgan', INSTALLED);
    await pickExercise(page, 'Barbell Bench Press');
    // Confirm the exercise selection actually landed (and had a moment to persist to
    // IndexedDB -- AppStateContext writes on every dispatch, but that write is async) before
    // reloading, or the reload below can race it and land back on the picker instead.
    await expect(logSetButton(page)).toBeVisible();

    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 20000 });
    await expect(logSetButton(page)).toBeVisible();

    await page.context().setOffline(true);
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(1);

    // Kill + reopen the app while STILL offline: the queued write must survive in the durable
    // IndexedDB outbox regardless of which screen re-renders first (the exercise selection itself,
    // AppStateContext, and the exercise catalog's own persisted query cache may not have flushed to
    // IndexedDB before this reload -- both are covered elsewhere, e.g. reload-persistence.spec.ts;
    // this test is specifically about the write). The outbox detail list proves it by content, not
    // just count.
    await page.reload();
    const outboxLink = page.getByRole('button', { name: /1 change waiting to sync/i });
    await expect(outboxLink).toBeVisible();
    await outboxLink.click();
    await expect(page.getByText(/logged BW × 8/i)).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();

    // Reconnect -- the outbox drains on its own (no duplicate-insert re-check here; that's
    // covered thoroughly by the fast suite's offline-outbox.spec.ts, which isn't fighting this
    // spec's SW/catalog-cache timing).
    await page.context().setOffline(false);
    await expect(anyChangesWaiting(page)).toBeHidden({ timeout: 15000 });
  });

  // Regression test for the reported production incident: create an exercise while lie-fi (the
  // request keeps failing/retrying, but navigator.onLine stays true, so this write is never
  // "paused"), then genuinely go offline before logging the dependent set (so THAT write IS
  // paused) and reload while still offline -- needs the SW-precached shell like the durability
  // tests above, since a real `setOffline(true)` blocks the page's own reload in plain `vite dev`.
  // Before the fix, restoreOutbox registered every paused write ahead of every not-paused one on
  // restore, regardless of true submit order, so the paused, later-submitted log-set could end up
  // ahead of the earlier, still-retrying create it depends on -- and because a write that keeps
  // throwing (an unresolved temp exercise id) never settles, that permanently deadlocked the WHOLE
  // outbox, not just the misordered pair, matching the reported "nothing could sync" symptom. This
  // is a real-browser durability check on top of the deterministic unit coverage in
  // frontend/src/lib/offlineExerciseCreate.test.js and outboxPersistence.test.js, which control the
  // paused/not-paused timing exactly; here it depends on winning a real (if generous) retry-backoff
  // race, so the assertions below hold regardless of exactly when the create's own retry loop
  // happens to flip to paused -- the invariant that matters is "never permanently stuck", not the
  // precise interleaving.
  // Ending a workout clears the liveSession cache entry, but the persister's write is throttled
  // (1s default), so a reload landing inside that window boots from a snapshot taken BEFORE the
  // end. The restored session carries a REAL id -- unlike the `{ id: null }` offline placeholder
  // contextSessionId is built to ignore -- so the finished session gets treated as live and its
  // still-cached sets render under "This workout". See
  // docs/incidents/2026-08-08-ended-workout-resurrected-by-persisted-cache.md.
  //
  // NOTE this does NOT deterministically reproduce that race -- whether the reload beats the
  // throttled persist is a matter of timing, and locally the persist usually wins, so this spec
  // passes with or without the endedSessions guard. It is kept for the end-to-end property it does
  // pin ("an ended workout stays ended across a reload, through the real service worker"). The
  // guard itself is covered deterministically in frontend/src/hooks/useLiveSession.test.jsx, which
  // forces the pre-end snapshot via a dehydrate/hydrate round trip and genuinely fails without it.
  test('an ended workout stays ended across a reload, instead of resurfacing as "This workout"', async ({ page, request }) => {
    await registerHousehold(page, request, 'Quinn', INSTALLED);
    await pickExercise(page, 'Barbell Bench Press');
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(1);

    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 20000 });

    // Not endWorkout(): its closing of the end-workout sheet is a click this spec cannot afford
    // between the End and the reload. The sheet is in memory only, so the reload closes it anyway.
    await page.getByRole('button', { name: 'End workout' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'End workout' }).click();
    await expect(page.getByRole('dialog', { name: 'Workout done' })).toBeVisible();

    // Reload IMMEDIATELY -- inside the persister's throttle window, which is exactly what a silent
    // tryForceUpdate does after a deploy. Deliberately no wait: waiting is what hid this.
    await page.reload();

    // Offline, so nothing can refetch liveSession and quietly paper over a stale restore.
    await page.context().setOffline(true);

    // Assert the two liveSession-driven signals directly rather than navigating to the exercise
    // screen: reaching it needs the exercise catalog, which an immediate reload hasn't re-warmed,
    // and that would make this spec fail for a reason unrelated to what it's testing. If
    // liveSession is suppressed here, contextSessionId is null and the ended session's cached
    // sets cannot reach "This workout" -- that leak is downstream of exactly this value.
    await expect(workoutBar(page)).toBeHidden();
    // The person pill's live-session dot is the other consumer of the same query -- same signal
    // offline-reads.spec.ts uses.
    await expect(
      page.locator('.person-pill-scroll').getByRole('button', { name: /Quinn/ }).getByTestId('live-session-dot'),
    ).toHaveCount(0);

    await page.context().setOffline(false);
  });

  test('create-then-log-set survives a reload mid-lie-fi without the outbox permanently deadlocking', async ({ page, request }) => {
    await registerHousehold(page, request, 'Reload Lie-fi', INSTALLED);
    await expect(page).toHaveURL(/\/app\/log/);

    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 20000 });

    const faults = await failNetwork(page, API_ONLY);
    await addOwnExercise(page, 'Reload Regression Press');
    await expect(outboxCountText(page, 1)).toBeVisible();
    // Navigation is synchronous now, off the optimistic row the modal writes into the cache --
    // handleExerciseCreated no longer awaits a catalog/picker refetch, so this needs no generous
    // timeout and there is no in-flight refetch left to be stranded by the setOffline below. The
    // wait stays because the set logged next targets this screen.
    await expect(logSetButton(page)).toBeVisible();

    // Genuinely offline for the dependent set -- submitted after the create, landing in the
    // opposite (paused) cohort if the create's own retry hasn't also flipped to paused yet.
    await page.context().setOffline(true);
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(outboxCountText(page, 2)).toBeVisible();

    await page.reload();
    await expect(outboxCountText(page, 2)).toBeVisible();

    // Real connectivity returns for both.
    faults.stop();
    await page.context().setOffline(false);

    await expect(anyChangesWaiting(page)).toBeHidden({ timeout: 30000 });
    await expect(page.locator('#main-content').getByText('Reload Regression Press')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(1);
  });
});
