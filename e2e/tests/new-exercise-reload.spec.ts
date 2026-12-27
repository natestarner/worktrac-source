import { test, expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addOwnExercise, logSetButton } from './support/exercises';

// The query cache is written to disk at most once a second, so a reload inside the second after an
// exercise is created restores lists from before it, stamped fresh, while the URL names it. The Log
// page then stood in for the exercise for up to a minute (#651). Hitting that second by reloading is a
// coin toss, so this puts the earlier saved copy back by hand, from a same-origin page that isn't the app.
const CACHE_KEY = 'worktrac-query-cache';

function savedCache(page: Page): Promise<string | undefined> {
  return page.evaluate(
    (key) =>
      new Promise<string | undefined>((resolve) => {
        const open = indexedDB.open('keyval-store');
        open.onsuccess = () => {
          const get = open.result.transaction('keyval', 'readonly').objectStore('keyval').get(key);
          get.onsuccess = () => resolve(get.result);
          get.onerror = () => resolve(undefined);
        };
        open.onerror = () => resolve(undefined);
      }),
    CACHE_KEY,
  );
}

function putSavedCache(page: Page, value: string): Promise<void> {
  return page.evaluate(
    ([key, saved]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('keyval-store');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const put = open.result.transaction('keyval', 'readwrite').objectStore('keyval').put(saved, key);
          put.onsuccess = () => resolve();
          put.onerror = () => reject(put.error);
        };
      }),
    [CACHE_KEY, value],
  );
}

test('a reload right after creating an exercise opens it, from lists saved before it existed', async ({ page, request }) => {
  await registerHousehold(page, request, 'Remy');
  await expect(page.getByRole('button', { name: '+ Add your own exercise' })).toBeVisible();
  let before: string | undefined;
  await expect
    .poll(async () => {
      before = await savedCache(page);
      return !!before?.includes('"person-exercises"') && before.includes('"exercises"');
    })
    .toBe(true);

  await addOwnExercise(page, 'Zorp Squat');
  await expect(page).toHaveURL(/\/app\/log\/exercise\/\d+$/);
  const exerciseUrl = page.url();

  await page.goto('/robots.txt');
  await putSavedCache(page, before!);
  await page.goto(exerciseUrl);

  await expect(logSetButton(page)).toBeVisible();
  await expect(page.locator('#main-content').getByText('Zorp Squat').first()).toBeVisible();
  await expect(page).toHaveURL(exerciseUrl);
});
