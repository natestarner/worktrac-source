import { expect, test, type APIResponse } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, startNewRoutine } from './support/exercises';
import { routineCard } from './support/routineCards';

// A routine saved while the person's routine list is still on its FIRST load (Duet loop 2, fold-in
// c: loop 1's two lower retries). TanStack joins a first load in flight instead of refetching, so a
// save's invalidation was absorbed: the load's answer from before the save arrived, stood as fresh for
// the 60s staleTime, and the new routine was missing from the list. refreshRoutineLists cancels
// first, then refetches.
//
// The first load here is the boot warm's (offlineCacheWarm prefetches the list at sign-in). It is held
// until the save has landed, then answered with what the server said BEFORE the save: an empty list.
test('a routine saved during the list\'s first load is on the list', async ({ page, request }) => {
  let held = false;
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/api\/people\/\d+\/routines(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET' || held) return route.continue();
    held = true;
    const before: APIResponse = await route.fetch();
    await released;
    await route.fulfill({ response: before });
  });

  await registerHousehold(page, request, 'Hollis', { throughScreens: true });
  await expect.poll(() => held).toBe(true);

  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Zorp Held');
  await addExerciseToRoutine(page, 'Barbell Bench Press');
  const saved = page.waitForResponse((r) => r.request().method() === 'POST' && /\/routines$/.test(r.url()));
  await page.getByRole('button', { name: 'Save routine' }).click();
  expect((await saved).ok()).toBe(true);

  // The pre-save answer arrives last.
  release();

  // Well inside the 60s it would otherwise stand for.
  await expect(routineCard(page, 'Zorp Held')).toBeVisible({ timeout: 10000 });
});
