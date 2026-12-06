import { test, expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, dismissPrCelebration, logSetAt, tapLogSet } from './support/exercises';

const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';

function routinesTab(page: Page) {
  return page.getByLabel('Sections').getByRole('link', { name: 'Routines' });
}

function historyTab(page: Page) {
  return page.getByLabel('Sections').getByRole('link', { name: 'History' });
}

// Routine runs end to end (phase 1d): a finished routine says so ("Push Day complete", how long,
// who, which time), History names the routine on the workout with its length, the Routines list
// counts it, and the routine's report shows the runs and each step over time. The offline half of
// the same flow is parity-routine-start.spec.ts.
test('a finished routine is counted, named in History and reported', async ({ page, request }) => {
  await registerHousehold(page, request, 'Tamsin');

  await routinesTab(page).click();
  await page.getByRole('button', { name: 'New routine' }).click();
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
  await addExerciseToRoutine(page, BENCH);
  await addExerciseToRoutine(page, PRESS);
  await page.getByRole('button', { name: 'Save routine' }).click();

  // Never done: the row says so, and the report has nothing to show yet.
  await expect(page.getByText('Not done yet', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'See report' }).click();
  await expect(page).toHaveURL(/\/app\/routines\/\d+\/report$/);
  await expect(page.getByRole('heading', { name: 'Push Day', level: 1 })).toBeVisible();
  await expect(page.getByText('Not done yet.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '← Routines' }).click();

  // First run: a set at each step, then end the routine and the workout together.
  await page.getByRole('button', { name: 'Start routine' }).click();
  await expect(page.getByText('1 of 2')).toBeVisible();
  await logSetAt(page, 135, 5);
  await page.getByRole('button', { name: 'Next exercise' }).click();
  await expect(page.getByText('2 of 2')).toBeVisible();
  await logSetAt(page, 40, 8);
  await page.getByRole('button', { name: 'Finish routine' }).click();
  const ask = page.getByRole('dialog', { name: 'End Push Day?' });
  await expect(ask.getByText('2 of 2 done', { exact: true })).toBeVisible();
  await ask.getByRole('button', { name: 'End routine & workout' }).click();

  // Routine complete follows the question. A one-person household is still asked who else trains
  // with them, under it.
  const complete = page.getByRole('dialog', { name: 'Push Day complete' });
  await expect(complete.getByText(/^\d+ min · Tamsin · 1st time$/)).toBeVisible();
  await expect(complete.getByText('Who else trains with you?')).toBeVisible();
  await complete.getByRole('button', { name: 'Just me' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Session in progress')).toHaveCount(0);

  // History names the routine on the workout, with how long it took.
  await historyTab(page).click();
  await expect(page.locator('.history-block-routine').first()).toHaveText(/^Push Day · \d+ min$/);

  // The Routines list counts it, and the report has the run.
  await routinesTab(page).click();
  await expect(page.getByText(/^Done once · last /)).toBeVisible();
  await page.getByRole('button', { name: 'See report' }).click();
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary.getByText('Times done', { exact: true })).toBeVisible();
  await expect(summary.getByRole('definition').first()).toHaveText('1');
  await expect(summary.getByText('Tamsin', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: BENCH }).getByText(/135\s?lb\s?×\s?5/)).toBeVisible();
  await expect(page.getByRole('region', { name: PRESS }).getByText(/40\s?lb\s?×\s?8/)).toBeVisible();
  await expect(page.getByText(/^\d+ min · 2 sets$/)).toBeVisible();
  await page.getByRole('button', { name: '← Routines' }).click();

  // Second run, ending the routine only: the workout carries on, and this is the 2nd time.
  await page.getByRole('button', { name: 'Start routine' }).click();
  await expect(page.getByText('1 of 2')).toBeVisible();
  await tapLogSet(page);
  await dismissPrCelebration(page);
  await expect(page.getByText(/^Set \d+$/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Next exercise' }).click();
  await page.getByRole('button', { name: 'Finish routine' }).click();
  await page.getByRole('dialog', { name: 'End Push Day?' }).getByRole('button', { name: 'End routine only' }).click();
  const second = page.getByRole('dialog', { name: 'Push Day complete' });
  await expect(second.getByText(/^\d+ min · Tamsin · 2nd time$/)).toBeVisible();
  await second.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Session in progress')).toBeVisible();

  await routinesTab(page).click();
  await expect(page.getByText(/^Done 2 times · last /)).toBeVisible();
});

// Routine complete names every exercise the "New PR!" celebration fired for -- read off the same
// fold as the set badges (historyPrFlags.js). 2a's test pass found it listing only est. 1RM records
// on exercises done before, so a first workout's second set beating its first got "New PR!" mid-run
// and no line at the end.
test('Routine complete names a best set during the run', async ({ page, request }) => {
  await registerHousehold(page, request, 'Odile');

  await routinesTab(page).click();
  await page.getByRole('button', { name: 'New routine' }).click();
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Bench Only');
  await addExerciseToRoutine(page, BENCH);
  await page.getByRole('button', { name: 'Save routine' }).click();
  await expect(page.getByText('Not done yet', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Start routine' }).click();
  await expect(page.getByText('1 of 1')).toBeVisible();
  await logSetAt(page, 100, 5);
  await logSetAt(page, 110, 5);
  await page.getByRole('button', { name: 'Finish routine' }).click();
  await page.getByRole('dialog', { name: 'End Bench Only?' }).getByRole('button', { name: 'End routine only' }).click();

  const complete = page.getByRole('dialog', { name: 'Bench Only complete' });
  await expect(complete.getByRole('list', { name: 'New records' }).getByText(`New best on ${BENCH}`, { exact: true })).toBeVisible();
});
