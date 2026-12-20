import { expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, dismissPrCelebration, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { routineCard } from './support/routineCards';

const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';

// A tab tap straight after reconnecting, retried until the screen changes (parity-routine-start says
// why: the sync strip coming or going can move the tab bar under the tap).
async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

// A routine's own page (the routines list hand-off, loop 1, Dec 20, 2026) reads the routines the
// device holds, so it opens and starts the same with no signal as online. The routine is built online
// in setup, since saving one needs a connection; opening its page and starting from it run in the mode.
forEachConnectivityMode<Record<string, never>>("a routine's page opens and starts it, in every mode", {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Isla');
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: 'New routine' }).click();
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, BENCH);
    await addExerciseToRoutine(page, PRESS);
    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByText('Not done yet', { exact: true })).toBeVisible();
    return {};
  },

  navigate: async (page) => {
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await expect(routineCard(page, 'Push Day')).toBeVisible();
  },

  act: async (page) => {
    await routineCard(page, 'Push Day').getByRole('button', { name: 'Push Day', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Push Day', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Start Push Day', exact: true }).click();
  },

  assert: async (page) => {
    await expect(page.getByText('1 of 2')).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
  },

  // The run reached the server: History names the routine on the workout (still running, so the
  // name alone). Not the card's "Done today": a run still going is counted on the list only when the
  // list is next fetched (its end refreshes it; parity-routine-start ends it first).
  afterReconnect: async (page) => {
    await openTab(page, 'History', /\/app\/history$/);
    await expect(page.locator('.history-block-routine').first()).toHaveText('Push Day', { timeout: 15000 });
  },
});
