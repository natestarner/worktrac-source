import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { searchTrigger } from './support/exercises';

// An open exercise is a route, /app/log/exercise/<id> (searchRoute.js). A malformed escape in that
// address -- a hand-typed or truncated link like /app/log/exercise/%E0 -- made decodeURIComponent
// throw. It runs during render and inside AppStateContext's reducer, above every error boundary
// but the boot one, so the whole app went to its error screen. It now names no exercise, and the
// Log page shows.
//
// The address is reached by a history push + popstate, not page.goto: Vite's dev server answers a
// malformed path with an empty 404 before the app loads, so a goto never reaches the app locally.
// The deployed web hosts (Static Web Apps, lower and production) serve the app for it, and the
// router then reads exactly this pathname -- the same code path a popstate drives.

test('a malformed exercise link opens the Log page, not the error screen', async ({ page, request }) => {
  await registerHousehold(page, request, 'Alex');
  await expect(searchTrigger(page)).toBeVisible();

  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.evaluate(() => {
    window.history.pushState({}, '', '/app/log/exercise/%E0');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page).toHaveURL(/\/app\/log\/exercise\/%E0$/);

  await expect(searchTrigger(page)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to sign in' })).toHaveCount(0);
  await expect(page.getByText('Something went wrong', { exact: false })).toHaveCount(0);
  expect(errors.filter((message) => /URI/i.test(message))).toEqual([]);

  // And the app still works from there: the Log tab and another tab answer.
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page).toHaveTitle('History · Huddle');
});
