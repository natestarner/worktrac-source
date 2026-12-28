import { expect, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { chooseFromRoutineMenu } from './support/routineCards';

// "Replace" on an exercise in the builder (Nate, 2026-12-28): the new one takes the old one's place, with its rest, note
// and reps, never its weight. It is the draft on this device, so it is the same in every mode; saving is online-only.

const NAME = 'Zorp Replace';
const OLD = 'Barbell Bench Press';
const NEW = 'Dumbbell Floor Press';

const sheet = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const details = (page: Page, name: string) => routineBuilder(page).getByRole('button', { name: new RegExp(`^Details: ${name}`) });

async function expectReplaced(page: Page) {
  await expect(routineBuilder(page).getByRole('button', { name: /^Reorder: / })).toHaveCount(3);
  await expect(details(page, OLD)).toHaveCount(0);
  await expect(routineBuilder(page).getByRole('button', { name: `Details: ${NEW} (2 of 3)` })).toBeVisible();
  await expect(routineBuilder(page).getByText('Until done · 8 reps · Slow down', { exact: true })).toBeVisible();
}

forEachConnectivityMode<void>('an exercise is replaced in place in every mode, and saves once connected', {
  async setup(page, request) {
    const email = await registerHousehold(page, request, 'Runa');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await builder.getByRole('switch', { name: 'Timed' }).check();
    await addExercisesToRoutine(page, ['Air Squat', OLD, 'Plank']);
    await details(page, OLD).click();
    const step = sheet(page, OLD);
    await step.getByRole('button', { name: /^Add your targets/ }).click();
    await step.getByRole('textbox', { name: /^Target weight/ }).fill('135');
    await step.getByRole('textbox', { name: /^Target reps/ }).fill('8');
    await step.getByRole('button', { name: /^Add a step note/ }).click();
    await step.getByRole('textbox', { name: /^Step note/ }).fill('Slow down');
    await step.getByRole('button', { name: 'Done', exact: true }).click();
    // The builder has no tab bar, which the harness needs. Back leaves without asking; the draft stays.
    await page.goBack();
    await expect(page.getByRole('region', { name: 'Unsaved routine' })).toBeVisible();
  },

  async navigate(page) {
    if (await routineBuilder(page).isVisible()) return;
    await expect(async () => {
      await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
      await expect(page).toHaveURL(/\/app\/routines$/, { timeout: 2000 });
    }).toPass({ timeout: 15000 });
    await page.getByRole('button', { name: `Continue: ${NAME}` }).click();
    await expect(routineBuilder(page)).toBeVisible();
  },

  async act(page) {
    await details(page, OLD).click();
    await sheet(page, OLD).getByRole('button', { name: /^Replace: / }).click();
    const picker = sheet(page, `Replace ${OLD}`);
    await picker.getByRole('textbox', { name: 'Search all exercises' }).fill(NEW);
    await picker.getByRole('button', { name: new RegExp(`^${NEW}`) }).first().click();
    await sheet(page, NEW).getByRole('button', { name: 'Done', exact: true }).click();
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    await expectReplaced(page);
  },

  async afterReconnect(page) {
    await routineBuilder(page).getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
    await expect(page.getByRole('button', { name: /^Start / })).toBeVisible();
    await page.reload();
    // Read back from the server, not the draft.
    await chooseFromRoutineMenu(page, NAME, 'Edit');
    await expectReplaced(page);
    // Back to the list: the builder hides the tab bar the closing History check uses.
    await routineBuilder(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
  },
});
