import { test, expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, dismissPrCelebration, logSetAt, pickExercise, tapLogSet, startNewRoutine } from './support/exercises';
import { chooseFromRoutineMenu } from './support/routineCards';

const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';

function routinesTab(page: Page) {
  return page.getByLabel('Sections').getByRole('link', { name: 'Routines' });
}

function historyTab(page: Page) {
  return page.getByLabel('Sections').getByRole('link', { name: 'History' });
}

// Routine runs end to end (phase 1d): the routine's one end sheet shows what was done (the routine's
// card, which time this is), History names the routine on the workout with its length, the Routines list
// counts it, and the routine's report shows the runs and each step over time. The offline half of
// the same flow is parity-routine-start.spec.ts.
test('a finished routine is counted, named in History and reported', async ({ page, request }) => {
  await registerHousehold(page, request, 'Tamsin');

  await routinesTab(page).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
  await addExerciseToRoutine(page, BENCH);
  await addExerciseToRoutine(page, PRESS);
  await page.getByRole('button', { name: 'Save routine' }).click();

  // Never done: the row says so, and the report has nothing to show yet.
  await expect(page.getByText('Not done yet', { exact: true })).toBeVisible();
  await chooseFromRoutineMenu(page, 'Push Day', 'See report');
  await expect(page).toHaveURL(/\/app\/routines\/\d+\/report$/);
  await expect(page.getByRole('heading', { name: 'Push Day', level: 1 })).toBeVisible();
  await expect(page.getByText('Not done yet.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '← Routines' }).click();

  // First run: a set at each step, then end the routine and the workout together.
  await page.getByRole('button', { name: /^Start / }).click();
  await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
  await logSetAt(page, 135, 5);
  await page.getByRole('button', { name: 'Next exercise' }).click();
  await expect(page.getByText('2 of 2', { exact: true })).toBeVisible();
  await logSetAt(page, 40, 8);
  // All done: the card's button and the bar's say so together, and End workout makes way.
  const bar = page.getByRole('region', { name: 'Workout session' });
  await expect(bar.getByRole('button', { name: 'Finish routine' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'End workout' })).toHaveCount(0);
  await page.getByRole('region', { name: /^Routine: / }).getByRole('button', { name: 'Finish routine' }).click();
  // One sheet: the routine's card and which time this is, while it asks.
  const ask = page.getByRole('dialog', { name: 'End Push Day?' });
  await expect(ask.getByText('2 of 2 done · 1st time', { exact: true })).toBeVisible();
  await expect(ask.locator('.brand-card__stat').first()).toHaveText(/^2\s*exercises$/);
  await ask.getByRole('button', { name: 'End routine & workout' }).click();

  // A one-person household is still asked who else trains with them, on "Workout done", as after
  // any workout.
  const done = page.getByRole('dialog', { name: 'Workout done' });
  await expect(done.getByText('Who else trains with you?')).toBeVisible();
  await done.getByRole('button', { name: 'Just me' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Session in progress')).toHaveCount(0);

  // History names the routine on the workout, with how long the workout took.
  await historyTab(page).click();
  await expect(page.locator('.history-block-routine').first()).toHaveText('Push Day');
  await expect(page.locator('.history-block-time').first()).toHaveText(/ · (\d+ min|\d+ s|under a minute)$/i);

  // The Routines list counts it, and the report has the run.
  await routinesTab(page).click();
  await expect(page.getByText(/^Done today/)).toBeVisible();
  await chooseFromRoutineMenu(page, 'Push Day', 'See report');
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary.getByText('Times done', { exact: true })).toBeVisible();
  await expect(summary.getByRole('definition').first()).toHaveText('1');
  await expect(summary.getByText('Tamsin', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: BENCH }).getByText(/135\s?lb\s?×\s?5/)).toBeVisible();
  await expect(page.getByRole('region', { name: PRESS }).getByText(/40\s?lb\s?×\s?8/)).toBeVisible();
  await expect(page.getByText(/^\d+ min · 2 sets$/)).toBeVisible();
  await page.getByRole('button', { name: '← Routines' }).click();

  // Second run, ending the routine only: the workout carries on, and this is the 2nd time.
  await page.getByRole('button', { name: /^Start / }).click();
  await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
  await tapLogSet(page);
  await dismissPrCelebration(page);
  await expect(page.getByText(/^Set \d+$/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Next exercise' }).click();
  await page.getByRole('button', { name: 'End routine' }).click();
  const second = page.getByRole('dialog', { name: 'End Push Day?' });
  await expect(second.getByText('1 of 2 done · 1 skipped · 2nd time', { exact: true })).toBeVisible();
  await second.getByRole('button', { name: 'End routine only' }).click();
  // Nothing follows: the sheet showed what was done.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Session in progress')).toBeVisible();

  await routinesTab(page).click();
  await expect(page.getByText(/^Done today/)).toBeVisible();
  // A card says "Done today" however many times; the report has the count.
  await chooseFromRoutineMenu(page, 'Push Day', 'See report');
  await expect(page.getByRole('region', { name: 'Summary' }).getByRole('definition').first()).toHaveText('2');
});

// The routine's end sheet names every exercise the "New PR!" celebration fired for -- read off the
// same fold as the set badges (historyPrFlags.js). 2a's test pass found it listing only est. 1RM
// records on exercises done before, so a first workout's second set beating its first got "New PR!"
// mid-run and no line at the end.
test('the routine\'s end sheet names a best set during the run', async ({ page, request }) => {
  await registerHousehold(page, request, 'Odile');

  await routinesTab(page).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Bench Only');
  await addExerciseToRoutine(page, BENCH);
  await page.getByRole('button', { name: 'Save routine' }).click();
  await expect(page.getByText('Not done yet', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: /^Start / }).click();
  await expect(page.getByText('1 of 1', { exact: true })).toBeVisible();
  await logSetAt(page, 100, 5);
  await logSetAt(page, 110, 5);
  await page.getByRole('region', { name: /^Routine: / }).getByRole('button', { name: 'Finish routine' }).click();

  const ask = page.getByRole('dialog', { name: 'End Bench Only?' });
  await expect(ask.getByRole('list', { name: 'New records' }).getByText(`New best on ${BENCH}`, { exact: true })).toBeVisible();
});

// A workout that began before the routine (Nate, 2026-12-06): the routine's sheet counts its steps,
// and ending both then shows "Workout done" with the card for the WHOLE workout, which nothing has
// shown yet. A one-person household's "who else trains with you?" rides on it.
test('ending a routine and a workout that held more shows the workout card after the routine\'s', async ({ page, request }) => {
  await registerHousehold(page, request, 'Petra');

  await routinesTab(page).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Bench Only');
  await addExerciseToRoutine(page, BENCH);
  await page.getByRole('button', { name: 'Save routine' }).click();
  await expect(page.getByText('Not done yet', { exact: true })).toBeVisible();

  // A set before the routine starts: the workout is under way.
  await page.getByLabel('Sections').getByRole('link', { name: 'Log' }).click();
  await pickExercise(page, PRESS);
  await logSetAt(page, 40, 8);
  await expect(page.getByText('Session in progress')).toBeVisible();

  await routinesTab(page).click();
  await page.getByRole('button', { name: /^Start / }).click();
  await expect(page.getByText('1 of 1', { exact: true })).toBeVisible();
  await logSetAt(page, 135, 5);
  await page.getByRole('region', { name: /^Routine: / }).getByRole('button', { name: 'Finish routine' }).click();
  const ask = page.getByRole('dialog', { name: 'End Bench Only?' });
  await expect(ask.getByText('1 of 1 done · 1st time', { exact: true })).toBeVisible();
  // The routine's steps, not the workout's exercises: the press set before it is not the routine's.
  await expect(ask.locator('.brand-card__stat').first()).toHaveText(/^1\/1\s*step$/);
  await ask.getByRole('button', { name: 'End routine & workout' }).click();

  const done = page.getByRole('dialog', { name: 'Workout done' });
  await expect(done.locator('.brand-card')).toBeVisible();
  // Both exercises: the card is the whole workout, not the routine.
  await expect(done.locator('.brand-card__stat').first()).toHaveText(/^2\s*exercises$/);
  await expect(done.getByText('Who else trains with you?')).toBeVisible();
  await done.getByRole('button', { name: 'Just me' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Session in progress')).toHaveCount(0);
});

// End workout on the session bar while a routine runs asks the routine's question (Nate,
// 2026-12-06), so ending a routine looks the same however it is reached. It used to end the routine
// silently, with nothing to show what was done.
test('End workout during a routine asks the routine question', async ({ page, request }) => {
  await registerHousehold(page, request, 'Quill');

  await routinesTab(page).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
  await addExerciseToRoutine(page, BENCH);
  await addExerciseToRoutine(page, PRESS);
  await page.getByRole('button', { name: 'Save routine' }).click();
  await expect(page.getByText('Not done yet', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: /^Start / }).click();
  await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
  await logSetAt(page, 135, 5);
  await page.locator('.session-bar').getByRole('button', { name: 'End workout' }).click();

  const ask = page.getByRole('dialog', { name: 'End Push Day?' });
  await expect(ask.getByText('1 of 2 done · 1st time', { exact: true })).toBeVisible();
  await expect(ask.locator('.brand-card')).toBeVisible();
  await ask.getByRole('button', { name: 'End routine & workout' }).click();

  // A one-person household: the household question on "Workout done", as after any workout.
  const done = page.getByRole('dialog', { name: 'Workout done' });
  await done.getByRole('button', { name: 'Just me' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Session in progress')).toHaveCount(0);
});
