import { expect, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { chooseFromRoutineMenu, routineCard } from './support/routineCards';

// The routine builder (2026-12-04). Its draft is per-person app state written to localStorage
// synchronously, and adding exercises reads the library already on the device, so building a
// routine -- ticking several, "Add N" in the order ticked, the trip to the add screen and back --
// works the same in every connectivity mode, by one code path. Saving is online-only (a routine
// write is not idempotent), so the routine is saved after reconnecting, from a draft that has by
// then also survived a reload.
//
// The builder is opened online in `setup`: starting a NEW routine is gated offline, as it was for
// the old dialog. A draft already started can be continued in any mode, which is how `navigate`
// gets back to it after pinned-offline's trip through App Settings.

const NAME = 'Zorp Leg Day';

async function expectSteps(page: Page) {
  const builder = routineBuilder(page);
  await expect(builder.getByPlaceholder('Routine name (e.g. Push Day)')).toHaveValue(NAME);
  // Ticked squat, then press: added in that order, after the step already there.
  await expect(builder.getByRole('button', { name: 'Reorder: Barbell Bench Press (1 of 3)' })).toBeVisible();
  await expect(builder.getByRole('button', { name: 'Reorder: Barbell Back Squat (2 of 3)' })).toBeVisible();
  await expect(builder.getByRole('button', { name: 'Reorder: Dumbbell Overhead Press (3 of 3)' })).toBeVisible();
}

forEachConnectivityMode<void>('building a routine works the same in every mode, and it saves once connected', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Odile');
    await page.getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: 'New routine' }).click();
    await routineBuilder(page).getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExercisesToRoutine(page, ['Barbell Bench Press']);
    // The builder is a full page with no tab bar, so the harness's return to the Log tab needs the
    // Routines list under it first. Browser Back leaves without asking; the draft stays.
    await page.goBack();
    await expect(page.getByRole('region', { name: 'Unsaved routine' })).toBeVisible();
  },

  async navigate(page) {
    if (await routineBuilder(page).isVisible()) return;
    await page.getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: `Continue: ${NAME}` }).click();
    await expect(routineBuilder(page)).toBeVisible();
  },

  async act(page) {
    await addExercisesToRoutine(page, ['Barbell Back Squat', 'Dumbbell Overhead Press']);
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    await expectSteps(page);
  },

  // The draft survives a reload, and the same Save lands it.
  async afterReconnect(page) {
    await page.reload();
    await expectSteps(page);
    await routineBuilder(page).getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
    await expect(page.getByText(NAME, { exact: true })).toBeVisible();
    await expect(
      page.getByRole('img', { name: '3 exercises: Barbell Bench Press, Barbell Back Squat, Dumbbell Overhead Press' }),
    ).toBeVisible();
    // Saved means nothing is left to continue.
    await expect(page.getByRole('button', { name: `Continue: ${NAME}` })).toHaveCount(0);
  },
});

// A TIMED routine (phase 3): each step's settings, Duplicate and the total are the same draft, so they
// too work in every mode and are saved once connected. Opened online in `setup` for the same reason
// as above, with early access to timed routines turned on first.
const TIMED_NAME = 'Zorp Intervals';

async function expectTimedSteps(page: Page) {
  const builder = routineBuilder(page);
  await expect(builder.getByRole('button', { name: 'Reorder: Run (1 of 3)' })).toBeVisible();
  await expect(builder.getByRole('button', { name: 'Reorder: Run (2 of 3)' })).toBeVisible();
  await expect(builder.getByRole('button', { name: 'Reorder: Plank (3 of 3)' })).toBeVisible();
  // Two 5:00 runs and a 0:30 plank (the defaults), no rest: 10:30.
  await expect(builder.getByText('About 11 min', { exact: true })).toBeVisible();
}

forEachConnectivityMode<void>('building a timed routine works the same in every mode, and it saves once connected', {
  async setup(page, request) {
    const email = await registerHousehold(page, request, 'Odile');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: 'New routine' }).click();
    await routineBuilder(page).getByPlaceholder('Routine name (e.g. Push Day)').fill(TIMED_NAME);
    await addExercisesToRoutine(page, ['Run']);
    await routineBuilder(page).getByRole('checkbox', { name: 'Timed' }).check();
    await page.goBack();
    await expect(page.getByRole('region', { name: 'Unsaved routine' })).toBeVisible();
  },

  async navigate(page) {
    if (await routineBuilder(page).isVisible()) return;
    await page.getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: `Continue: ${TIMED_NAME}` }).click();
    await expect(routineBuilder(page)).toBeVisible();
  },

  async act(page) {
    const builder = routineBuilder(page);
    await builder.getByRole('button', { name: 'Details: Run (1 of 1)' }).click();
    await page.getByLabel('Step note: Run (1 of 1)').fill('Easy pace');
    // Duplicate closes the step's sheet.
    await page.getByRole('button', { name: 'Duplicate: Run (1 of 1)' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await addExercisesToRoutine(page, ['Plank']);
  },

  async assert(page) {
    await expectTimedSteps(page);
    await routineBuilder(page).getByRole('button', { name: 'Details: Run (1 of 3)' }).click();
    await expect(page.getByLabel('Step note: Run (1 of 3)')).toHaveValue('Easy pace');
    await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  },

  async afterReconnect(page) {
    await page.reload();
    await expectTimedSteps(page);
    await routineBuilder(page).getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
    await expect(page.getByText(TIMED_NAME, { exact: true })).toBeVisible();
    // On the routine's own card: Explore's timed cards carry the same tag wherever it shows.
    await expect(routineCard(page, TIMED_NAME).getByText('Timed', { exact: true })).toBeVisible();
    await expect(page.getByText('About 11 min · 2 exercises', { exact: true })).toBeVisible();
    await expect(page.getByRole('img', { name: '2 exercises: Run, Plank' })).toBeVisible();
    // The copy carries the step note too: open the saved routine and read it back.
    await chooseFromRoutineMenu(page, TIMED_NAME, 'Edit');
    await routineBuilder(page).getByRole('button', { name: 'Details: Run (2 of 3)' }).click();
    await expect(page.getByLabel('Step note: Run (2 of 3)')).toHaveValue('Easy pace');
    await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click();
    // Back to the list: the builder hides the tab bar the closing History check uses.
    await routineBuilder(page).getByRole('button', { name: '← Routines' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
  },
});
