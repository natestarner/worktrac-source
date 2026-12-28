import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import {
  addExercisesToRoutine,
  dismissPrCelebration,
  routineBuilder,
  startNewRoutine,
  tapLogSet,
} from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// Alternatives in a self-paced routine. The routine comes with them, Swap changes today's exercise and
// "Keep for next time" is a queued write shown at once from the routine this device holds, so all of it is
// the same in every mode. Saving the routine itself is online-only, so it is set up first.

const NAME = 'Zorp Push';
const BENCH = 'Barbell Bench Press';
const DUMBBELL = 'Dumbbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';

const picture = (page: Page, name: string) => page.getByTestId('routine-pills').getByRole('button', { name, exact: true });
const sheet = (page: Page, name: string) => page.getByRole('dialog', { name });

forEachConnectivityMode<void>('an exercise is swapped in a self-paced routine and kept for next time, in every mode', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Petra');
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExercisesToRoutine(page, [BENCH, PRESS]);

    await builder.getByRole('button', { name: new RegExp(`^Details: ${BENCH}`) }).click();
    const step = sheet(page, BENCH);
    await step.getByRole('button', { name: /^Add an alternative/ }).click();
    const add = sheet(page, 'Add an alternative');
    await add.getByRole('textbox', { name: 'Search all exercises' }).fill(DUMBBELL);
    await add.getByRole('button', { name: new RegExp(`^${DUMBBELL}`) }).first().click();
    await step.getByRole('button', { name: `Add a note for ${DUMBBELL}` }).click();
    await step.getByRole('textbox', { name: `Note for ${DUMBBELL}` }).fill('No spotter needed');
    await step.getByRole('button', { name: 'OK', exact: true }).click();
    await step.getByRole('button', { name: 'Done', exact: true }).click();
    await builder.getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);

    // Read back from the server, and offered on the routine's own page.
    await page.reload();
    await page.getByText(NAME, { exact: true }).click();
    await expect(page.getByText(`or ${DUMBBELL}`, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: `Start ${NAME}` }).click();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
  },

  async act(page) {
    // Entering a mode can leave the exercise's page.
    await picture(page, BENCH).click();
    await page.getByRole('button', { name: 'Swap', exact: true }).click();
    const swap = sheet(page, `Swap ${BENCH}`);
    await expect(swap.getByText('No spotter needed')).toBeVisible();
    await swap.getByRole('button', { name: new RegExp(`^${DUMBBELL}`) }).click();
    await swap.getByRole('switch', { name: 'Keep for next time' }).click();
    await swap.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByText(`Instead of ${BENCH}`, { exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: /^Weight \(/ }).fill('50');
    await page.getByRole('textbox', { name: /^Reps/ }).fill('8');
    await tapLogSet(page);
    await dismissPrCelebration(page);
  },

  async assert(page) {
    // The step is done, on the exercise that was done.
    await expect(picture(page, `${DUMBBELL}, done`)).toBeVisible();
    await expect(picture(page, PRESS)).toBeVisible();
    // Kept: the routine's own page has it from now on.
    await page.getByRole('link', { name: 'Routines' }).click();
    await page.getByText(NAME, { exact: true }).click();
    await expect(page.getByText(`Instead of ${BENCH}`, { exact: true })).toBeVisible();
    // With its own tip, not the bench press's.
    await expect(page.getByText('No spotter needed')).toBeVisible();
  },

  async afterReconnect(page) {
    // The same, read back from the server.
    await page.reload();
    await expect(page.getByText(`Instead of ${BENCH}`, { exact: true })).toBeVisible({ timeout: 15000 });
  },
});
