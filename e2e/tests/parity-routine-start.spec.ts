import { expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, dismissPrCelebration, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';

function pill(page: Page, name: string) {
  return page.getByTestId('routine-pills').getByRole('button', { name, exact: true });
}

// A tab tap straight after reconnecting, retried until the screen changes. In WebKit under load
// about one such tap in twelve was lost (2026-12-06): no dialog open, no navigation. The likely
// cause, not caught in the act: the sync strip above the tab bar ("Syncing...", "All caught up.") is
// in the page's flow, so when it comes or goes the tab bar moves and the tap hits what slid under
// it. historyConvergence.ts retries its own History tap for the same kind of reason. A person taps
// again; so does this.
async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

// Starting a routine records a run (phase 1d). The device names the run with a key at the Start
// tap, every set logged in it carries that key, and the server opens the run the first time it
// sees one; finishing it is one more queued write. So starting, logging and finishing a routine
// must work the same with no signal as online -- and the run must reach the server afterwards.
//
// Routine CRUD needs a connection, so the routine is built online in setup. Everything from the
// Start tap on runs in the mode.
forEachConnectivityMode<{ personName: string }>('starting a routine records a run, in every mode', {
  setup: async (page, request) => {
    const personName = 'Rune';
    await registerHousehold(page, request, personName);

    await page.getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: 'New routine' }).click();
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, BENCH);
    await addExerciseToRoutine(page, PRESS);
    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByText('Not done yet', { exact: true })).toBeVisible();
    return { personName };
  },

  navigate: async (page) => {
    await page.getByRole('link', { name: 'Routines' }).click();
    await expect(page.getByRole('button', { name: 'Start routine' })).toBeVisible();
  },

  act: async (page) => {
    await page.getByRole('button', { name: 'Start routine' }).click();
    await expect(page.getByText('1 of 2')).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
  },

  assert: async (page, { personName }) => {
    await expect(pill(page, `${BENCH}, done`)).toBeVisible();

    // Finish with the workout still going: the routine question, then Routine complete. Which
    // time this is comes from the Routines list the device holds, so it reads "1st time" in every
    // mode -- the run is not counted there until it has landed.
    await page.getByRole('button', { name: 'Next exercise' }).click();
    await expect(page.getByText('2 of 2')).toBeVisible();
    await page.getByRole('button', { name: 'Finish routine' }).click();
    const ask = page.getByRole('dialog', { name: 'End Push Day?' });
    await expect(ask.getByText('1 of 2 done · 1 skipped', { exact: true })).toBeVisible();
    await ask.getByRole('button', { name: 'End routine only' }).click();

    const complete = page.getByRole('dialog', { name: 'Push Day complete' });
    await expect(complete.getByText(new RegExp(`^\\d+ min · ${personName} · 1st time$`))).toBeVisible();
    await complete.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('2 of 2')).toHaveCount(0);
    await expect(page.getByText('Session in progress')).toBeVisible();
  },

  // The run reached the server: the Routines list counts it, and History names the routine on
  // the workout (still running, so the name alone).
  afterReconnect: async (page) => {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(page.getByText(/^Done once · last /)).toBeVisible({ timeout: 15000 });
    await openTab(page, 'History', /\/app\/history$/);
    await expect(page.locator('.history-block-routine').first()).toHaveText('Push Day', { timeout: 15000 });
  },
});
