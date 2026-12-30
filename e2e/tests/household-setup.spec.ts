import { APIRequestContext, Browser, expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { STARTERS_HEADING } from './support/exercises';

// Nearly every spec starts from registerHousehold, which signs up over the API instead of through the
// screens. That is only fair if both leave the same thing behind: the same household on the server,
// and the same saved state on the device. This compares the two, so a change to what signing up does
// fails here rather than leaving every other spec testing a household nobody can have.

// Ids, times and addresses differ between any two households; everything else must not.
function withoutIdentity(value: string, email: string): string {
  return value
    .replaceAll(email, '<email>')
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/g, '<time>')
    .replace(/\d+/g, '#');
}

async function signUpAndDescribe(browser: Browser, request: APIRequestContext, throughScreens: boolean) {
  const page = await browser.newPage();
  const email = await registerHousehold(page, request, 'Imogen', { throughScreens });
  await expect(page).toHaveURL(/\/app\/log$/);
  await expect(page.getByText(STARTERS_HEADING)).toBeVisible();

  // The query cache reaches IndexedDB at most once a second, so wait until the last thing the app
  // loads for a new household is in it.
  const cachedQueries = () =>
    page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const open = indexedDB.open('keyval-store');
          open.onerror = () => resolve([]);
          open.onsuccess = () => {
            try {
              const get = open.result.transaction('keyval', 'readonly').objectStore('keyval').get('worktrac-query-cache');
              get.onerror = () => resolve([]);
              get.onsuccess = () => {
                const queries = JSON.parse(get.result ?? '{}').clientState?.queries ?? [];
                resolve(queries.map((q) => `${JSON.stringify(q.queryKey)} ${q.state.status}`).sort());
              };
            } catch {
              resolve([]);
            }
          };
        }),
    );
  await expect
    .poll(async () => (await cachedQueries()).filter((q) => /"(exercises|history|routines|roster)"/.test(q)).length, {
      timeout: 20000,
    })
    .toBe(4);

  // Minus `worktrac-outbox-migrated`: "there is no old-format queue left to look for", written by
  // whichever boot first gets round to checking (outboxPersistence.js). Signing up through the screens
  // leaves it to the next reload, and opening signed in may do it at once. A new household has no old
  // queue, so it changes nothing.
  const storage = (
    await page.evaluate(() => Object.entries(localStorage).sort(([a], [b]) => a.localeCompare(b)))
  ).filter(([key]) => !key.startsWith('worktrac-outbox-migrated:'));
  const token = storage.find(([key]) => key === 'workout-tracker-token')?.[1];
  expect(token, 'signed in').toBeTruthy();
  const { apiUrl } = await (await request.get('/config.json')).json();
  const me = await request.get(`${apiUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  expect(me.status()).toBe(200);

  const described = {
    server: withoutIdentity(JSON.stringify(await me.json()), email),
    // The session and the correlation id are random per device: only that they exist is compared.
    device: storage.map(([key, value]) => [
      withoutIdentity(key, email),
      /token|correlation/.test(key) ? '<random>' : withoutIdentity(value, email),
    ]),
    cached: (await cachedQueries()).map((q) => withoutIdentity(q, email)),
  };
  await page.close();
  return described;
}

test('a household set up directly is the same as one made through the sign-up screens', async ({ browser, request }) => {
  const screens = await signUpAndDescribe(browser, request, true);
  const direct = await signUpAndDescribe(browser, request, false);
  expect(direct).toEqual(screens);
});
