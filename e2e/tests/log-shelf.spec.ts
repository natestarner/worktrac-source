import { APIRequestContext, Page, expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, pickExercise, setStepperPair, tapLogSet } from './support/exercises';
import { openLogPastWorkout, pickWorkoutDay } from './support/history';
import { waitForOutboxDrain } from './support/offline';
import { forEachConnectivityMode } from './support/parity';

// The top of Log for someone with no routine yet (Nate, 2026-12-27): their own last workout from the day after it,
// then Explore's. Only their own is asserted here: which of Explore's are switched on is each environment's.

const again = (page: Page) => page.getByTestId('do-it-again');

async function personWithAWorkoutYesterday(page: Page, request: APIRequestContext) {
  await registerHousehold(page, request, 'Alma');
  await page.getByRole('link', { name: 'History' }).click();
  await openLogPastWorkout(page);
  const sheet = page.getByRole('dialog');
  const d = new Date(Date.now() - 24 * 60 * 60 * 1000);
  await pickWorkoutDay(sheet, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  await sheet.locator('input[type="time"]').fill('09:00');
  await sheet.getByRole('button', { name: 'Start adding sets' }).click();
  await pickExercise(page, 'Barbell Bench Press');
  await setStepperPair(page, 135, 8);
  await tapLogSet(page);
  await expect(page.getByText(/^Set 1$/)).toBeVisible();
  await dismissPrCelebration(page);
  await page.getByRole('button', { name: 'Done' }).click();
  await waitForOutboxDrain(page);
  await page.getByRole('link', { name: 'Log' }).click();
  await expect(again(page)).toContainText('Your workout yesterday');
}

test('Do it again saves the workout as a routine and begins it, and the shelf is gone', async ({ page, request }) => {
  await personWithAWorkoutYesterday(page, request);
  await expect(again(page)).toContainText('Upper push');
  await expect(again(page)).toContainText('1 exercise · 1 set');

  await again(page).click();
  await page.getByRole('button', { name: 'Start Upper push' }).click();

  // The first exercise, in the routine, with last time's numbers.
  await expect(page).toHaveURL(/\/app\/log\/exercise\//);
  await expect(page.getByText('1 of 1', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Weight (lb)' })).toHaveValue('135');

  // Back is the routine's own page, never the one whose Start would save it twice.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/routines\/\d+$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/log$/);
  await expect(page.getByText('This workout').or(page.getByText('Previously Logged')).first()).toBeVisible();
  await expect(again(page)).toHaveCount(0);
});

// Seeing it, opening it and taking it into the builder need nothing from the network. Start does (a routine is
// saved online everywhere in the app), and says so: DoItAgainPage.test.jsx.
forEachConnectivityMode<void>('the last workout is on the shelf, opens, and goes into the builder', {
  setup: personWithAWorkoutYesterday,

  act: async (page) => {
    await again(page).click();
  },

  assert: async (page) => {
    await expect(page.getByRole('heading', { name: 'Upper push', level: 1 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Steps' })).toContainText('Barbell Bench Press');
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByPlaceholder('Routine name (e.g. Push Day)')).toHaveValue('Upper push');
    await page.goBack();
    await page.goBack();
    await expect(again(page)).toBeVisible();
  },
});
