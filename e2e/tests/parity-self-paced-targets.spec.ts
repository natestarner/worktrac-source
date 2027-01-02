import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import {
  addExercisesToRoutine,
  dismissPrCelebration,
  logSetAt,
  routineBuilder,
  startNewRoutine,
  tapLogSet,
} from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// Sets, reps and weight targets in a self-paced routine: a set with a target starts at it, the target
// is the summary card's first page, and the pictures count its sets. All of it is read from what the
// device holds (the cached routine, and sets still waiting to sync), so it is the same in every mode.
// Saving a routine is online-only, so the targets are set up first.

const NAME = 'Zorp Strength';
const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';

const picture = (page: Page, name: string | RegExp) =>
  page.getByTestId('routine-pills').getByRole('button', { name, exact: true });
const weight = (page: Page) => page.getByRole('textbox', { name: /^Weight \(/ });
const reps = (page: Page) => page.getByRole('textbox', { name: /^Reps/ });

async function addTargets(page: Page, name: string) {
  await routineBuilder(page).getByRole('button', { name: new RegExp(`^Details: ${name}`) }).click();
  const sheet = page.getByRole('dialog', { name });
  for (const _ of [1, 2, 3]) await sheet.getByRole('button', { name: 'More sets' }).click();
  return sheet;
}

async function logAt(page: Page, w: string, r: string) {
  await expect(weight(page)).toHaveValue(w);
  await expect(reps(page)).toHaveValue(r);
  await tapLogSet(page);
  await dismissPrCelebration(page);
}

forEachConnectivityMode<void>('a self-paced routine starts each set at its target and counts it, in every mode', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Petra');
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExercisesToRoutine(page, [BENCH, PRESS]);
    await expect(builder.getByText(/^Sets, weight and reps are optional\./)).toBeVisible();

    // Bench: two sets, each its own numbers.
    const bench = await addTargets(page, BENCH);
    await bench.getByRole('button', { name: 'Fewer sets' }).click();
    await bench.getByRole('switch', { name: 'Different weight and reps each set' }).check();
    for (const [i, [w, r]] of [['95', '12'], ['115', '10']].entries()) {
      await bench.getByLabel(new RegExp(`^Target weight, set ${i + 1}:`)).fill(w);
      await bench.getByLabel(new RegExp(`^Target reps, set ${i + 1}:`)).fill(r);
    }
    await bench.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(builder.getByText('95×12, 115×10 lb')).toBeVisible();

    // Press: the same numbers for all three, and a note for whoever does it.
    const press = await addTargets(page, PRESS);
    await press.getByRole('button', { name: /^Add a step note/ }).click();
    await press.getByRole('textbox', { name: /^Step note/ }).fill('Slow on the way down');
    await press.getByLabel(/^Target weight:/).fill('55');
    await press.getByLabel(/^Target reps:/).fill('8');
    await press.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(builder.getByText('3 sets · 55 lb × 8 · Slow on the way down')).toBeVisible();
    await builder.getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
    // Read back from the server, not the draft.
    await page.reload();
    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
  },

  async act(page) {
    // ×2 until the first set, then how many are in. (Entering a mode can leave the exercise's page.)
    await picture(page, `${BENCH}, 2 sets`).click();
    await logAt(page, '95', '12');
    await expect(picture(page, `${BENCH}, 1 of 2 sets`)).toBeVisible();
    // The next set takes ITS numbers, not the ones just lifted.
    await logAt(page, '115', '10');
    await expect(page.getByText('Both sets done')).toBeVisible();
    await page.getByRole('button', { name: 'Next exercise' }).click();
  },

  async assert(page) {
    await expect(picture(page, `${BENCH}, done`)).toBeVisible();
    await expect(picture(page, `${PRESS}, 3 sets`)).toBeVisible();
    await expect(page.getByText('55 lb × 8', { exact: true })).toBeVisible();
    await expect(page.getByText('Set 1 of 3', { exact: true })).toBeVisible();
    await expect(page.getByText('Slow on the way down')).toBeVisible();
    // Lifting something else changes that set only: the next one starts at the target again.
    await logSetAt(page, 50, 10);
    await expect(page.getByText('Set 2 of 3', { exact: true })).toBeVisible();
    await expect(weight(page)).toHaveValue('55');
    await expect(reps(page)).toHaveValue('8');
    await expect(picture(page, `${PRESS}, 1 of 3 sets`)).toBeVisible();
  },

  async afterReconnect(page) {
    // The same place after the sets reach the server and the page starts again.
    await page.reload();
    await expect(picture(page, `${BENCH}, done`)).toBeVisible({ timeout: 15000 });
    await expect(picture(page, `${PRESS}, 1 of 3 sets`)).toBeVisible();
  },
});
