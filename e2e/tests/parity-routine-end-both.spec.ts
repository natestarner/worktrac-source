import { expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, dismissPrCelebration, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

const BENCH = 'Barbell Bench Press';

// A tab tap straight after reconnecting, retried until the screen changes (the reason is in
// parity-routine-start.spec.ts's copy of this).
async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

// Ending a routine and the workout together, when the workout was the routine and nothing else
// (Nate, 2026-12-06): the routine question shows no card, Routine complete is the whole report, and
// its Done closes the sheet with "Workout saved to History." -- no second screen with the card.
// Whether the workout was only the routine is decided on the device at the Start tap (the run's
// freshWorkout), so it must read the same with no signal as online.
//
// A two-person household, so "who else trains with you?" is not asked under Routine complete.
// Routine CRUD needs a connection, so the routine is built online in setup.
forEachConnectivityMode<{ personName: string }>('ending a routine-only workout reports the run once, in every mode', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Nate');
    // Adding Sam makes Sam the active person; the routine is Sam's, and so is the workout.
    await page.getByRole('button', { name: '+ Add person' }).click();
    await page.getByPlaceholder('Name', { exact: true }).fill('Sam');
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.locator('.app-chrome').getByRole('button', { name: 'Sam', exact: true })).toBeVisible();

    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: 'New routine' }).click();
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, BENCH);
    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByText('Not done yet', { exact: true })).toBeVisible();
    return { personName: 'Sam' };
  },

  navigate: async (page) => {
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await expect(page.getByRole('button', { name: 'Start routine' })).toBeVisible();
  },

  act: async (page) => {
    await page.getByRole('button', { name: 'Start routine' }).click();
    await expect(page.getByText('1 of 1')).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
  },

  assert: async (page, { personName }) => {
    await page.getByRole('button', { name: 'Finish routine' }).click();
    const ask = page.getByRole('dialog', { name: 'End Push Day?' });
    await expect(ask.getByText('1 of 1 done', { exact: true })).toBeVisible();
    await expect(ask.locator('.brand-card')).toHaveCount(0);
    await ask.getByRole('button', { name: 'End routine & workout' }).click();

    const complete = page.getByRole('dialog', { name: 'Push Day complete' });
    await expect(complete.getByText(new RegExp(`^\\d+ min · ${personName} · 1st time$`))).toBeVisible();
    await expect(complete.locator('.brand-card')).toHaveCount(0);
    await complete.getByRole('button', { name: 'Done', exact: true }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Workout saved to History.', { exact: true })).toBeVisible();
    await expect(page.getByText('Session in progress')).toHaveCount(0);
  },

  // The run and the workout's end reached the server: the Routines list counts the run, and
  // History names the routine on the workout.
  afterReconnect: async (page) => {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(page.getByText(/^Done once · last /)).toBeVisible({ timeout: 15000 });
    await openTab(page, 'History', /\/app\/history$/);
    await expect(page.locator('.history-block-routine').first()).toContainText('Push Day', { timeout: 15000 });
  },
});
