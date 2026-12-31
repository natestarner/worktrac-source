import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addOwnExercise, backToPicker, dismissPrCelebration, endWorkout, pickExercise, routineBuilder, tapLogSet } from './support/exercises';
import { waitForOutboxDrain } from './support/offline';
import { forEachConnectivityMode } from './support/parity';
import { routineCard } from './support/routineCards';

// "Save as a routine" (Nate, 2026-12-27): a workout done without a routine opens the builder with its exercises
// already in it, from the end-workout card or from History. It fills the person's draft from what the device holds,
// so it must be the same with no signal, where the workout's sets are only queued writes. Only Save needs a
// connection, so the routine is saved after reconnecting.

const OWN = 'Zorp Curl';

async function logSets(page: Page, count: number) {
  for (let n = 1; n <= count; n++) {
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText(`Set ${n}`, { exact: true })).toBeVisible();
  }
}

async function expectSteps(page: Page, steps: [string, string][]) {
  const builder = routineBuilder(page);
  await expect(builder).toBeVisible();
  for (const [i, [name, sets]] of steps.entries()) {
    const step = builder.getByRole('button', { name: `Details: ${name} (${i + 1} of ${steps.length})` });
    await expect(step).toBeVisible();
    await expect(step).toContainText(sets);
  }
}

async function saveAndSee(page: Page, name: string, pictures: string) {
  await routineBuilder(page).getByRole('button', { name: 'Save routine' }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);
  await expect(routineCard(page, name)).toBeVisible();
  await expect(page.getByRole('img', { name: pictures })).toBeVisible();
}

// With an exercise made during the same workout, which offline has no id of the server's yet.
forEachConnectivityMode<void>('ending a workout can save it as a routine', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Odile');
  },
  act: async (page) => {
    await pickExercise(page, 'Barbell Back Squat');
    await logSets(page, 2);
    await backToPicker(page);
    await addOwnExercise(page, OWN);
    await logSets(page, 1);
    await page.getByRole('button', { name: 'End workout' }).first().click();
    await page.getByRole('dialog', { name: 'End this workout?' }).getByRole('button', { name: 'End and save as a routine' }).click();
  },
  assert: async (page) => {
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expectSteps(page, [['Barbell Back Squat', '2 sets'], [OWN, '1 set']]);
  },
  afterReconnect: async (page) => {
    await waitForOutboxDrain(page);
    await expectSteps(page, [['Barbell Back Squat', '2 sets'], [OWN, '1 set']]);
    await routineBuilder(page).getByPlaceholder('Routine name (e.g. Push Day)').fill('Zorp Day');
    await saveAndSee(page, 'Zorp Day', `2 exercises: Barbell Back Squat, ${OWN}`);
  },
});

forEachConnectivityMode<void>('a workout in History can be saved as a routine', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Odile');
    await pickExercise(page, 'Barbell Bench Press');
    await page.getByLabel('Weight', { exact: false }).first().fill('95');
    await logSets(page, 2);
    await backToPicker(page);
    await pickExercise(page, 'Barbell Overhead Press');
    await page.getByLabel('Weight', { exact: false }).first().fill('65');
    await logSets(page, 1);
    await endWorkout(page);
    await waitForOutboxDrain(page);
    await page.getByRole('link', { name: 'History' }).click();
    // The finished card names it too, for as long as it takes to close.
    await expect(page.getByRole('main').getByText('Barbell Overhead Press')).toBeVisible();
    await page.getByRole('link', { name: 'Log' }).click();
  },
  act: async (page) => {
    await page.getByRole('link', { name: 'History' }).click();
    await page.getByRole('button', { name: 'More: Today' }).click();
    await page.getByRole('dialog', { name: "Today's workout" }).getByRole('button', { name: /^Save as a routine/ }).click();
  },
  assert: async (page) => {
    // Named after the kind of workout it was.
    await expect(routineBuilder(page).getByPlaceholder('Routine name (e.g. Push Day)')).toHaveValue('Upper push');
    await expectSteps(page, [['Barbell Bench Press', '2 sets'], ['Barbell Overhead Press', '1 set']]);
    // Timed, the player has no last time to fill in, so the weights lifted come along.
    const timed = routineBuilder(page).getByRole('switch', { name: /^Timed/ });
    await timed.click();
    await expectSteps(page, [['Barbell Bench Press', '95 lb'], ['Barbell Overhead Press', '65 lb']]);
    await timed.click();
    await expectSteps(page, [['Barbell Bench Press', '2 sets'], ['Barbell Overhead Press', '1 set']]);
  },
  afterReconnect: async (page) => {
    await saveAndSee(page, 'Upper push', '2 exercises: Barbell Bench Press, Barbell Overhead Press');
  },
});
