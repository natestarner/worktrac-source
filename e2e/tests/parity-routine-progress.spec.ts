import { expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, dismissPrCelebration, logSetAt, pickExercise, tapLogSet, startNewRoutine, workoutBar } from './support/exercises';
import { waitForOutboxDrain } from './support/offline';
import { forEachConnectivityMode } from './support/parity';

const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';
const SQUAT = 'Barbell Back Squat';

function pill(page: Page, name: string) {
  return page.getByTestId('routine-pills').getByRole('button', { name, exact: true });
}

// A routine pill used to turn green purely for being behind the current position, so skipping
// ahead painted every exercise before it as complete. Green now means a set was logged at that
// step (utils/routineProgress.js), and a step passed over with nothing logged reads as skipped.
//
// "Done" is recorded at the tap, so a set logged with no signal has to turn its step green
// immediately, by the same path as online. That is the claim this spec runs in every mode.
//
// The flow is the "machine was taken" case from the handbook: skip ahead, do a later exercise, go
// back to fill in the gap -- the later one must stay done, and the one never touched stays skipped.
forEachConnectivityMode<{ personName: string }>('routine pills show what was logged, not how far you got', {
  // Routine CRUD needs a connection, and starting one is client-side state, so both happen here.
  setup: async (page, request) => {
    const personName = 'Pace';
    await registerHousehold(page, request, personName);

    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, BENCH);
    await addExerciseToRoutine(page, PRESS);
    await addExerciseToRoutine(page, SQUAT);
    await page.getByRole('button', { name: 'Save routine' }).click();
    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page.getByText('1 of 3', { exact: true })).toBeVisible();
    return { personName };
  },

  act: async (page) => {
    // Skip straight past Bench and Press to Squat, and log it.
    await pill(page, SQUAT).click();
    await expect(page.getByText('3 of 3', { exact: true })).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();

    // Go back to fill in Press.
    await pill(page, `${PRESS}, skipped`).click();
    await expect(page.getByText('2 of 3', { exact: true })).toBeVisible();
  },

  assert: async (page) => {
    // Squat stays done after going back; Bench was never touched, so it is skipped, not done.
    await expect(pill(page, `${SQUAT}, done`)).toBeVisible();
    await expect(pill(page, `${BENCH}, skipped`)).toBeVisible();
    await expect(pill(page, PRESS)).toHaveAttribute('aria-current', 'step');

    // Nothing is left AHEAD of Press, so there is no Next: it never revisits Squat.
    await expect(page.getByRole('button', { name: 'Next exercise' })).toHaveCount(0);

    // Log Press, then finish: the question owns up to the one step that was skipped, and the
    // workout carries on after "End routine only" in every mode. The sheet already showed what was
    // done, so nothing follows it.
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'End routine' }).click();
    const ask = page.getByRole('dialog', { name: 'End Push Day?' });
    await expect(ask.getByText('2 of 3 done · 1 skipped · 1st time', { exact: true })).toBeVisible();
    await ask.getByRole('button', { name: 'End routine only' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('3 of 3', { exact: true })).toHaveCount(0);
    await expect(workoutBar(page)).toBeVisible();
  },
});

// A routine starts fresh (Nate, 2026-12-26): an exercise already done in the workout, saved long before the
// routine began, is not a step done. One logged from the exercise list once it runs is.
forEachConnectivityMode<void>('a routine started partway through a workout starts fresh', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Petra');
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, BENCH);
    await addExerciseToRoutine(page, PRESS);
    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByRole('button', { name: /^Start / })).toBeVisible();

    await page.getByLabel('Sections').getByRole('link', { name: 'Log' }).click();
    await pickExercise(page, PRESS);
    await logSetAt(page, 40, 8);
    await waitForOutboxDrain(page);
    // Back from the server, in History: the form in which it used to count.
    await page.reload();
    await expect(workoutBar(page)).toBeVisible();
  },

  act: async (page) => {
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
  },

  assert: async (page) => {
    await expect(pill(page, BENCH)).toHaveAttribute('aria-current', 'step');
    await expect(pill(page, PRESS)).toBeVisible();

    await page.getByLabel('Sections').getByRole('link', { name: 'Log' }).click();
    await pickExercise(page, PRESS);
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(pill(page, `${PRESS}, done`)).toBeVisible();
    await expect(pill(page, BENCH)).toHaveAttribute('aria-current', 'step');
  },
});
