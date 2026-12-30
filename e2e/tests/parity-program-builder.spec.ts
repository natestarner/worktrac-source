import { expect, Page } from '@playwright/test';
import { showMyRoutines } from './support/exercises';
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
    await showMyRoutines(page);
    await page.getByRole('button', { name: 'New routine' }).click();
    await page.getByRole('dialog', { name: 'Make something new' }).getByRole('button', { name: /^Program/ }).click();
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
    await builder(page).getByRole('button', { name: 'Add workouts' }).click();
    const add = page.getByRole('region', { name: 'Add workouts' });
    await add.getByRole('button', { name: 'Leg Day', exact: true }).click();
    await add.getByRole('button', { name: 'Push Day', exact: true }).click();
    await add.getByRole('button', { name: 'Add 2' }).click();
    await builder(page).getByRole('button', { name: 'Week 1 options' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Duplicate/ }).click();
    await builder(page).getByRole('button', { name: 'More times' }).click();
  },

  async assert(page) {
    await expectWeeks(page);
  },

  async afterReconnect(page) {
    await page.reload();
    await expectWeeks(page);
    await builder(page).getByRole('button', { name: 'Save program' }).click();
    await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
    await expect(page.getByText('4 weeks · 8 workouts')).toBeVisible();
    await page.getByRole('button', { name: '← Routines' }).click();
    await expect(page.getByRole('region', { name: 'Programs' })).toContainText(NAME);
    await expect(page.getByRole('region', { name: 'Unsaved program' })).toHaveCount(0);
  },
});

async function expectWeeks(page: Page) {
  // In the order they were ticked.
  for (const week of ['Week 1', 'Week 2']) {
    await expect(builder(page).getByRole('group', { name: week }).locator('.routine-step-name')).toHaveText(['Leg Day', 'Push Day']);
  }
  await expect(builder(page).getByText('2 weeks, 2 times: 4 weeks')).toBeVisible();
}
