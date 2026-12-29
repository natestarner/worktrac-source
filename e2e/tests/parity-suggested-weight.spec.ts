import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExercisesToRoutine, dismissPrCelebration, routineBuilder, startNewRoutine, tapLogSet } from './support/exercises';
import { waitForOutboxDrain } from './support/offline';
import { forEachConnectivityMode } from './support/parity';

// PARITY spec: a suggested weight, across online / lie-fi / hard-offline / pinned-offline from one assertion
// body. The offer is worked out from what the device holds, and taking it is one queued write that moves the
// target, so the set opens at the new weight and the target is there next time, whenever it syncs.

const NAME = 'Zorp Row Day';
const ROW = 'Barbell Row';

const weight = (page: Page) => page.getByRole('textbox', { name: /^Weight \(/ });
const reps = (page: Page) => page.getByRole('textbox', { name: /^Reps/ });
const offer = (page: Page) => page.getByRole('button', { name: 'Try 102.5 lb', exact: true });

async function startRoutine(page: Page) {
  await page.getByRole('link', { name: 'Routines' }).click();
  await page.getByRole('button', { name: /^Start / }).click();
  await expect(weight(page)).toBeVisible();
}

forEachConnectivityMode<void>('hitting every set of a target offers a little more, and taking it moves the target', {
  // Six writes one after another, and lower answers each in 2 to 6 s under a full run (run 52186636430).
  drainTimeout: 45_000,
  async setup(page, request) {
    await registerHousehold(page, request, 'Odell');
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExercisesToRoutine(page, [ROW]);
    await builder.getByRole('button', { name: new RegExp(`^Details: ${ROW}`) }).click();
    const sheet = page.getByRole('dialog', { name: ROW });
    await sheet.getByRole('button', { name: /^Add your targets/ }).click();
    await sheet.getByLabel(/^Target weight:/).fill('100');
    await sheet.getByLabel(/^Target reps:/).fill('8');
    await sheet.getByRole('button', { name: 'Done', exact: true }).click();
    await builder.getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);

    // The first time there is nothing to go by. Every set at its target.
    await startRoutine(page);
    await expect(offer(page)).toHaveCount(0);
    for (let i = 1; i <= 3; i += 1) {
      await expect(weight(page)).toHaveValue('100');
      await tapLogSet(page);
      await dismissPrCelebration(page);
    }
    await expect(page.getByText('All 3 sets done')).toBeVisible();
    await page.getByRole('region', { name: /^Routine: / }).getByRole('button', { name: 'Finish routine' }).click();
    const ask = page.getByRole('dialog', { name: 'End this workout?' });
    await ask.getByRole('button', { name: 'End workout' }).click();
    // A household of one is asked who else trains with them.
    await page.getByRole('dialog', { name: 'Workout done' }).getByRole('button', { name: 'Close' }).click();
    await waitForOutboxDrain(page);
    await startRoutine(page);
    await expect(offer(page)).toBeVisible();
  },

  async navigate(page) {
    // Entering a mode can reload, which keeps the routine but may leave its exercise.
    const picture = page.getByTestId('routine-pills').getByRole('button').first();
    await expect(picture).toBeVisible();
    if (!(await weight(page).isVisible())) await picture.click();
    await expect(weight(page)).toHaveValue('100');
  },

  async act(page) {
    await expect(page.getByText('You hit 3 × 8 last time')).toBeVisible();
    await offer(page).click();
    await expect(weight(page)).toHaveValue('102.5');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(weight(page)).toHaveValue('100');
    await offer(page).click();
  },

  async assert(page) {
    await expect(page.getByText('102.5 lb × 8')).toBeVisible();
    await expect(page.getByText('+2.5', { exact: true })).toBeVisible();
    await expect(weight(page)).toHaveValue('102.5');
    await expect(reps(page)).toHaveValue('8');
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 2 of 3', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
    await expect(weight(page)).toHaveValue('102.5');
  },

  async afterReconnect(page) {
    // From the server: the target moved, and its sets are still three.
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: NAME }).first().click();
    await expect(page.getByText('3 sets · 102.5 lb × 8')).toBeVisible({ timeout: 15000 });
  },
});
