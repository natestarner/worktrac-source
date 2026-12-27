import { test, expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, logSetButton, pickExercise } from './support/exercises';
import { API_ONLY, failNetwork } from './support/faults';
import { waitForOutboxDrain } from './support/offline';

// The number typed is the number saved, whatever the connection does (Nate, 2026-12-27). Real keystrokes, and
// Log set tapped straight from the keys. typed-numbers.spec.ts and number-boxes.spec.ts do it online.
const LIVE_SETS = /\/live-sets$/;

// The set's line in the list, not the same words in a record's celebration.
const setRow = (page: Page, text: string) => page.locator('#main-content').getByText(text, { exact: true });

async function logTyped(page: Page, weight: string, reps: string) {
  // The boxes hold last time's numbers once those are read, and the last set's after a set.
  await expect(page.getByRole('textbox', { name: 'Reps' })).not.toHaveValue('');
  await page.getByRole('textbox', { name: 'Weight (lb)' }).click();
  await page.keyboard.type(weight);
  await page.getByRole('textbox', { name: 'Reps' }).click();
  await page.keyboard.type(reps);
  await logSetButton(page).click();
  await expect(setRow(page, `${weight} lb × ${reps}`)).toBeVisible();
  await dismissPrCelebration(page);
}

async function correctTo(page: Page, weight: string, reps: string) {
  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Edit set' });
  for (const [box, value] of [['Weight (lb)', weight], ['Reps', reps]]) {
    await sheet.getByRole('textbox', { name: box }).fill(value);
  }
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
}

// Read back from the server, by a page that has nothing of its own waiting.
async function expectSaved(page: Page, sets: string[]) {
  await waitForOutboxDrain(page);
  await page.reload();
  await expect(logSetButton(page)).toBeVisible();
  for (const set of sets) await expect(setRow(page, set)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(sets.length);
}

test.describe('Numbers typed with bad signal', () => {
  test.beforeEach(async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');
  });

  test('typed and corrected with no signal', async ({ page }) => {
    const outage = await failNetwork(page, API_ONLY);
    await logTyped(page, '42.5', '7');
    await logTyped(page, '102.5', '1');
    await logTyped(page, '7.25', '15');
    await correctTo(page, '8.75', '14');
    outage.stop();
    await expectSaved(page, ['42.5 lb × 7', '102.5 lb × 1', '8.75 lb × 14']);
  });

  test('corrected twice while the first save is on its way', async ({ page }) => {
    await page.route(LIVE_SETS, async (route) => {
      await new Promise((resolve) => { setTimeout(resolve, 3000); });
      await route.continue().catch(() => {});
    });
    await logTyped(page, '42.5', '7');
    await correctTo(page, '47.5', '9');
    await correctTo(page, '52.5', '11');
    await expectSaved(page, ['52.5 lb × 11']);
  });

  test('saved, but the answer is lost, and corrected meanwhile', async ({ page }) => {
    let lost = 0;
    await page.route(LIVE_SETS, async (route) => {
      if (lost >= 2) return route.continue();
      lost += 1;
      await route.fetch();
      return route.abort('failed');
    });
    await logTyped(page, '42.5', '7');
    await correctTo(page, '47.5', '9');
    await expectSaved(page, ['47.5 lb × 9']);
  });

  test('two sets while nothing answers, and Huddle opened again', async ({ page }) => {
    const never = (route: { request: () => { method: () => string }; fallback: () => Promise<void> }) =>
      route.request().method() === 'GET' ? route.fallback() : new Promise<void>(() => {});
    await page.route(API_ONLY, never);
    await logTyped(page, '42.5', '7');
    await logTyped(page, '37.5', '12');
    await page.unroute(API_ONLY, never);
    await page.reload();
    await expectSaved(page, ['42.5 lb × 7', '37.5 lb × 12']);
  });
});
