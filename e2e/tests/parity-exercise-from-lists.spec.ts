import { Page, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { backToPicker, logSetAt, pickExercise } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// An exercise on PRs or in a workout on History opens its own page with one tap, and Back brings the
// list back as it was left: the search and all. Both lists and the page read the History this device
// holds, so every mode does the same. If an assertion ever needs to branch on ctx.mode, that is a
// divergence for resilience.md's register, not an `if`.

const EXERCISE = 'Barbell Back Squat';

async function thereAndBack(page: Page, from: 'PRs' | 'History') {
  await page.getByRole('link', { name: from }).click();
  await page.getByLabel('Search exercises').fill('squat');
  if (from === 'History') await page.getByRole('button', { name: `View progress for ${EXERCISE}` }).click();
  else await page.getByTestId('pr-row').filter({ hasText: EXERCISE }).click();

  await expect(page).toHaveURL(/\/app\/trends\/exercise\//);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('exercise-progress')).toContainText('225');
  await expect(page.getByRole('button', { name: 'Exercise history' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Muscles and video' })).toBeVisible();

  await page.locator('#main-content').getByRole('button', { name: `← ${from}` }).click();
  await expect(page.getByLabel('Search exercises')).toHaveValue('squat');
  await expect(page.locator('#main-content').getByText('Barbell Bench Press')).toHaveCount(0);
}

forEachConnectivityMode<void>('an exercise on PRs or History opens its page, and Back returns to the same list', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Nate');
    await pickExercise(page, EXERCISE);
    await logSetAt(page, 225, 5);
    await backToPicker(page);
    await pickExercise(page, 'Barbell Bench Press');
    await logSetAt(page, 135, 5);
  },
  act: async (page) => {
    await thereAndBack(page, 'PRs');
  },
  assert: async (page) => {
    await thereAndBack(page, 'History');
  },
});
