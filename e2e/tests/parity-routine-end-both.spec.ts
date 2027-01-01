import { expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, dismissPrCelebration, logSetButton, tapLogSet, startNewRoutine, workoutBar } from './support/exercises';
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
// (Nate, 2026-12-06): ONE sheet. With every exercise done it is the workout's own (Nate, 2026-12-26),
// and "End workout" closes it with "Workout saved to History" -- no second screen. Whether the workout was only the routine is decided on the device at the Start
// tap (the run's freshWorkout), so it must read the same with no signal as online.
//
// A two-person household, so "who else trains with you?" is not asked.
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
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, BENCH);
    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByText('Not done yet', { exact: true })).toBeVisible();
    return { personName: 'Sam' };
  },

  navigate: async (page) => {
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await expect(page.getByRole('button', { name: /^Start / })).toBeVisible();
  },

  act: async (page) => {
    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page.getByText('1 of 1', { exact: true })).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
  },

  assert: async (page, { personName }) => {
    await page.getByRole('region', { name: /^Routine: / }).getByRole('button', { name: 'Finish routine' }).click();
    // Sam is somebody else on Nate's login, and is named (Nate, 2026-12-31).
    const ask = page.getByRole('dialog', { name: 'End Sam’s workout?' });
    const card = ask.locator('.brand-card');
    await expect(card.getByText(personName, { exact: true })).toBeVisible();
    await expect(card.locator('.brand-card__stat').first()).toHaveText(/^1\s*exercise$/);
    await ask.getByRole('button', { name: 'End workout' }).click();

    // The same card, now with what to beat next time (Nate, 2026-12-30), and no second question about the routine.
    const done = page.getByRole('dialog', { name: 'Workout done' });
    await expect(done.getByRole('heading', { name: 'Beat this next time' })).toBeVisible();
    await done.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(workoutBar(page)).toHaveCount(0);

    // Started again straight away, it is a fresh run: the ended workout's set is not in it. With no
    // signal neither workout has a server id, and the new one listed the old one's queued set as its
    // own Set 1, every step ticked (Duet run, Dec 8).
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page.getByText('1 of 1', { exact: true })).toBeVisible();
    await expect(logSetButton(page)).toBeVisible();
    await expect(page.getByText('Set 1', { exact: true })).toHaveCount(0);
  },

  // The run and the workout's end reached the server: the Routines list counts the run, and
  // History names the routine on the workout.
  afterReconnect: async (page) => {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(page.getByText(/^Done today/)).toBeVisible({ timeout: 15000 });
    await openTab(page, 'History', /\/app\/history$/);
    await expect(page.locator('.history-block-routine').first()).toContainText('Push Day', { timeout: 15000 });
  },
});
