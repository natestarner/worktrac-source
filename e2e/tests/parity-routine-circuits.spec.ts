import { expect, type Locator, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addEmptyCircuit, addExercisesToRoutine, dismissPrCelebration, dragIntoCircuit, routineBuilder, routinePicker, startNewRoutine, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { chooseFromRoutineMenu } from './support/routineCards';

// Several circuits in a timed routine, and a superset in a self-paced one (V206, V207). Building is the draft
// on this device, playing and logging read the routine it holds, so all three are the same in every mode.
// Saving is online-only: the first saves once connected, the others are built and saved in setup.

const box = (page: Page, name: string) => routineBuilder(page).getByRole('group', { name, exact: true });
const player = (page: Page) => page.getByRole('region', { name: 'Routine player' });
const done = (sheet: Locator) => sheet.getByRole('button', { name: 'Done', exact: true }).click();

async function openRoutines(page: Page) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

async function newRoutine(page: Page, name: string, exercises: string[], { timed = false } = {}) {
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  const builder = routineBuilder(page);
  await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(name);
  if (timed) await builder.getByRole('switch', { name: 'Timed' }).check();
  await addExercisesToRoutine(page, exercises);
}

// More options, then the exercises of a group of their own.
async function addSuperset(page: Page, names: string[]) {
  await addEmptyCircuit(page);
  await box(page, 'Superset/circuit').getByRole('button', { name: /^Add exercises/ }).click();
  await pickAndAdd(page, names);
}

// The list so far, dragged into a circuit, then a second circuit after it with new exercises.
async function addSecondCircuit(page: Page, names: string[]) {
  await addEmptyCircuit(page);
  await dragIntoCircuit(page, 'Push-up', 'Air Squat');
  await expect(box(page, 'Superset').getByText('3 rounds')).toBeVisible();
  await addEmptyCircuit(page);
  await box(page, 'Superset/circuit').getByRole('button', { name: /^Add exercises/ }).click();
  await pickAndAdd(page, names);
}

// Only a circuit is a box: an exercise on its own is a row in a plain list, with its sets.
async function expectOnItsOwn(page: Page, name: string, summary: string) {
  await expect(box(page, name)).toHaveCount(0);
  await expect(box(page, 'Workout').getByRole('button', { name: new RegExp(`^Reorder: ${name}`) })).toBeVisible();
  await expect(box(page, 'Workout').getByText(summary, { exact: true })).toBeVisible();
}

async function pickAndAdd(page: Page, names: string[]) {
  const picker = routinePicker(page);
  const field = picker.getByPlaceholder('Search all exercises');
  for (const name of names) {
    await field.fill(name);
    await picker.getByRole('button', { name, exact: true }).click();
  }
  await picker.getByRole('button', { name: new RegExp(`^Add ${names.length} `) }).click();
  await expect(routineBuilder(page)).toBeVisible();
}

async function save(page: Page) {
  await routineBuilder(page).getByRole('button', { name: 'Save routine' }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);
  // The address changes just before the draft is put away, so a reload on the address alone can bring it back.
  await expect(page.getByRole('button', { name: /^Start / })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Unsaved routine' })).toHaveCount(0);
  // Read back from the server, not the draft.
  await page.reload();
  await expect(page.getByRole('button', { name: /^Start / })).toBeVisible();
}

const MIX = 'Zorp Mix';

async function expectCircuits(page: Page) {
  await expect(box(page, 'Strength').getByText('3 rounds')).toBeVisible();
  await expect(box(page, 'Strength').getByRole('button', { name: /^Reorder: / })).toHaveCount(2);
  await expect(box(page, 'Superset 2').getByText('2 rounds')).toBeVisible();
  await expect(box(page, 'Superset 2').getByRole('button', { name: /^Reorder: / })).toHaveCount(2);
  await expectOnItsOwn(page, 'Hammer Curl', '3 sets · Until done');
}

forEachConnectivityMode<void>('several circuits are built the same in every mode, and save once connected', {
  async setup(page, request) {
    const email = await registerHousehold(page, request, 'Odile');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await newRoutine(page, MIX, ['Push-up', 'Air Squat'], { timed: true });
    // The builder has no tab bar, which the harness needs. Back leaves without asking; the draft stays.
    await page.goBack();
    await expect(page.getByRole('region', { name: 'Unsaved routine' })).toBeVisible();
  },

  async navigate(page) {
    if (await routineBuilder(page).isVisible()) return;
    await openRoutines(page);
    await page.getByRole('button', { name: `Continue: ${MIX}` }).click();
    await expect(routineBuilder(page)).toBeVisible();
  },

  async act(page) {
    await addSecondCircuit(page, ['Plank', 'Burpee']);
    await box(page, 'Superset 1').getByRole('button', { name: /^Edit Superset 1/ }).click();
    const first = page.getByRole('dialog', { name: 'Superset 1' });
    await first.getByRole('button', { name: 'Rename Superset 1' }).click();
    await first.getByRole('textbox', { name: 'Name', exact: true }).fill('Strength');
    await done(page.getByRole('dialog', { name: 'Strength' }));

    const rounds = box(page, 'Superset 2').locator('.routine-rounds-value');
    while (Number(await rounds.textContent()) > 2) await box(page, 'Superset 2').getByRole('button', { name: 'Fewer rounds' }).click();

    // One on its own after them both, for three sets.
    await routineBuilder(page).getByRole('button', { name: 'Add exercises', exact: true }).click();
    await pickAndAdd(page, ['Hammer Curl']);
    await box(page, 'Workout').getByRole('button', { name: /^Details: Hammer Curl/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Hammer Curl' });
    for (const _ of [2, 3]) await sheet.getByRole('button', { name: 'More sets' }).click();
    await done(sheet);
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    await expectCircuits(page);
  },

  async afterReconnect(page) {
    await page.reload();
    await expectCircuits(page);
    await save(page);
    await chooseFromRoutineMenu(page, MIX, 'Edit');
    await expectCircuits(page);
    // Back to the list: the builder hides the tab bar the closing History check uses.
    await routineBuilder(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
  },
});

// Nate, 2026-12-28: the same two ways in as a timed routine, once the workout has exercises.
const DAY = 'Zorp Day';

async function expectAround(page: Page) {
  for (const [name, exercise] of [['Warm-up', 'Jumping Jack'], ['Workout', 'Push-up'], ['Cool-down', "Child's Pose"]]) {
    await expect(box(page, name).getByRole('button', { name: /^Reorder: / })).toHaveCount(1);
    await expect(box(page, name).getByRole('button', { name: new RegExp(`^Reorder: ${exercise}`) })).toBeVisible();
  }
}

forEachConnectivityMode<void>('a self-paced routine gets a warm-up and a cool-down after its workout, in every mode', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Wanda');
    await newRoutine(page, DAY, ['Push-up']);
    await page.goBack();
    await expect(page.getByRole('region', { name: 'Unsaved routine' })).toBeVisible();
  },

  async navigate(page) {
    if (await routineBuilder(page).isVisible()) return;
    await openRoutines(page);
    await page.getByRole('button', { name: `Continue: ${DAY}` }).click();
    await expect(routineBuilder(page)).toBeVisible();
  },

  async act(page) {
    await routineBuilder(page).getByRole('button', { name: 'More options' }).click();
    await page.getByRole('dialog', { name: 'More options' }).getByRole('button', { name: /^Warm-up/ }).click();
    await pickAndAdd(page, ['Jumping Jack']);
    await addExercisesToRoutine(page, ["Child's Pose"], 'Cool-down');
  },

  async assert(page) {
    await expectAround(page);
  },

  async afterReconnect(page) {
    await page.reload();
    await expectAround(page);
    await save(page);
    await chooseFromRoutineMenu(page, DAY, 'Edit');
    await expectAround(page);
    await routineBuilder(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
  },
});

const PLAYED = 'Zorp Two';

forEachConnectivityMode<void>('the player goes through one circuit and then the next, in every mode', {
  async setup(page, request) {
    const email = await registerHousehold(page, request, 'Petra');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await newRoutine(page, PLAYED, ['Push-up', 'Air Squat'], { timed: true });
    await addSecondCircuit(page, ['Dumbbell Lateral Raise', 'Hammer Curl']);
    await box(page, 'Superset 1').getByRole('button', { name: 'Fewer rounds' }).click();
    await save(page);
  },

  async navigate(page) {
    await openRoutines(page);
    await expect(page.getByText(PLAYED, { exact: true })).toBeVisible();
  },

  async act(page) {
    await page.getByRole('button', { name: /^Start / }).click();
    await player(page).getByRole('button', { name: /^Start now/ }).click();
  },

  async assert(page) {
    const step = player(page).locator('.player-step-count');
    const next = player(page).getByRole('button', { name: /^Done, continue to/ });
    // Reps wait for a tap, so each of these is a step the player moved on by itself.
    for (const place of [/Superset.1.·.Round.1.of.2.*Step.1.of.2/, /Round.1.of.2.*Step.2.of.2/, /Round.2.of.2.*Step.1.of.2/, /Round.2.of.2.*Step.2.of.2/]) {
      await expect(step).toHaveText(place);
      await next.click();
    }
    await expect(step).toHaveText(/Superset.2/);
    await expect(player(page).getByRole('heading', { name: 'Dumbbell Lateral Raise' })).toBeVisible();
    await player(page).getByRole('button', { name: 'Minimize player' }).click();
    await expect(page.getByRole('region', { name: 'Routine playing' })).toBeVisible();
  },
});

const GYM = 'Zorp Gym';
const BENCH = 'Barbell Bench Press';
const ROW = 'Barbell Row';
const picture = (page: Page, name: string) => page.getByTestId('routine-pills').getByRole('button', { name, exact: true });
const onLog = (page: Page, name: string) => expect(page.locator('.exercise-detail-name')).toHaveText(name);
const next = (page: Page) => page.getByRole('button', { name: 'Next exercise' });

async function log(page: Page) {
  await tapLogSet(page);
  await dismissPrCelebration(page);
}

forEachConnectivityMode<void>('Next goes around a superset and nothing moves by itself, in every mode', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Casey');
    await newRoutine(page, GYM, ['Hammer Curl']);
    await addSuperset(page, [BENCH, ROW]);
    const rounds = box(page, 'Superset').locator('.routine-rounds-value');
    while (Number(await rounds.textContent()) > 2) await box(page, 'Superset').getByRole('button', { name: 'Fewer rounds' }).click();
    await save(page);
    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page.getByText('1 of 3', { exact: true })).toBeVisible();
  },

  async act(page) {
    // Entering a mode can leave the exercise's page.
    await picture(page, `${BENCH}, 2 sets`).click();
    await log(page);
    // Still on the bench until Next is tapped, and its rest waits for the row.
    await onLog(page, BENCH);
    await expect(page.locator('.routine-bar').getByText('rest', { exact: true })).toHaveCount(0);
    await next(page).click();
    await onLog(page, ROW);
    await log(page);
    await expect(page.locator('.routine-bar').getByText('rest', { exact: true })).toBeVisible();
    await next(page).click();
  },

  async assert(page) {
    await onLog(page, BENCH);
    await expect(page.getByText('Round 2 of 2', { exact: true })).toBeVisible();
    await expect(picture(page, `${BENCH}, 1 of 2 sets`)).toBeVisible();
    await expect(picture(page, `${ROW}, 1 of 2 sets`)).toBeVisible();
  },

  async afterReconnect(page) {
    // The same place after the sets reach the server and the page starts again.
    await page.reload();
    await expect(picture(page, `${BENCH}, 1 of 2 sets`)).toBeVisible({ timeout: 15000 });
    await expect(picture(page, `${ROW}, 1 of 2 sets`)).toBeVisible();
  },
});
