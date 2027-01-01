import { expect, Page } from '@playwright/test';
import { showMyPrograms, showMyRoutines } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { householdWithProgram } from './support/programs';

// Making a program: a draft kept on the device, over routines already there, so it is built the same in every mode.
// Saving needs a connection, so it is saved after one comes back, from a draft that has by then survived a reload.
// Opened online in `setup`, as parity-routine-builder does: starting a NEW one is gated.

const NAME = 'Zorp Strong';
const builder = (page: Page) => page.getByRole('region', { name: 'Program builder' });

forEachConnectivityMode<void>('making a program works the same in every mode, and it saves once connected', {
  async setup(page, request) {
    await householdWithProgram(page, request, 'Nora', {
      name: 'Another One',
      routines: { 'Push Day': ['Barbell Bench Press'], 'Leg Day': ['Barbell Back Squat'] },
      weeks: [['Push Day']],
      started: false,
    });
    await page.getByRole('link', { name: 'Routines' }).click();
    await showMyPrograms(page);
    await page.getByRole('button', { name: 'New program' }).click();
    await builder(page).getByRole('textbox', { name: 'Program name' }).fill(NAME);
    await builder(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('region', { name: 'Unsaved program' })).toBeVisible();
  },

  async navigate(page) {
    if (await builder(page).isVisible()) return;
    await page.getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: `Continue: ${NAME}` }).click();
    await expect(builder(page)).toBeVisible();
  },

  async act(page) {
    await builder(page).getByRole('button', { name: 'Add routines to week 1' }).click();
    const add = page.getByRole('region', { name: 'Add routines' });
    await add.getByRole('button', { name: 'Leg Day', exact: true }).click();
    await add.getByRole('button', { name: 'Push Day', exact: true }).click();
    await add.getByRole('button', { name: 'Add 2' }).click();
    await builder(page).getByRole('button', { name: 'Fewer weeks' }).click();
    await builder(page).getByRole('button', { name: 'Duplicate week 1 into weeks 2–3' }).click();
    // Changed here, it is this program's alone (Nate, 2026-12-30): nothing is sent until the program is saved.
    await builder(page).getByRole('button', { name: /^Details: Push Day/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Edit this routine' }).click();
    const routine = page.getByRole('region', { name: 'Routine builder' });
    await expect(routine).toContainText(`Changes every week of ${NAME}. Push Day on your Routines tab stays as it is.`);
    await routine.getByRole('textbox', { name: 'Routine name' }).fill('Push Heavy');
    await routine.getByRole('button', { name: 'Done' }).click();
  },

  async assert(page) {
    await expectWeeks(page);
  },

  async afterReconnect(page) {
    await page.reload();
    await expectWeeks(page);
    await builder(page).getByRole('button', { name: 'Save program' }).click();
    await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
    await expect(page.getByText('3 weeks · 6 workouts')).toBeVisible();
    await page.getByRole('button', { name: '← Programs' }).click();
    await expect(page.getByRole('region', { name: 'Programs' })).toContainText(NAME);
    await expect(page.getByRole('region', { name: 'Unsaved program' })).toHaveCount(0);
    await showMyRoutines(page);
    await expect(page.getByRole('heading', { name: 'Push Day' })).toBeVisible();
    await expect(page.getByText('Push Heavy')).toHaveCount(0);
  },
});

async function expectWeeks(page: Page) {
  // In the order they were ticked. Only the first week is open, so the others name theirs.
  await expect(builder(page).getByRole('group', { name: 'Week 1' }).locator('.routine-step-name')).toHaveText(['Leg Day', 'Push Heavy']);
  for (const week of ['Week 2', 'Week 3']) await expect(builder(page).getByRole('group', { name: week })).toContainText('Leg Day, Push Heavy');
  await expect(builder(page).getByRole('group', { name: 'Program length' })).toContainText('3 weeks');
}
