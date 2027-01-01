import { expect, Locator, Page, test } from '@playwright/test';
import { showMyPrograms } from './support/exercises';
import { householdWithProgram } from './support/programs';

// Nate, 2026-12-31: a workout's row on a program's page opened only on its name, not on its arrow. A press on a button
// scales it, and a name stretched over its row lost the row the moment it was pressed. Playwright's click() lands in
// the middle of the name, so these press where the arrow is.
async function pressAtTheEnd(page: Page, box: Locator, fromRight = 12) {
  await box.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await box.boundingBox())!;
  await page.mouse.move(x + width - fromRight, y + height / 2);
  await page.mouse.down();
  await page.waitForTimeout(150); // a finger's press, longer than the press takes to show
  await page.mouse.up();
}

test('a program opened from Programs goes back there, and its rows open wherever they are pressed', async ({ page, request }) => {
  await householdWithProgram(page, request, 'Nora', {
    name: 'Zorp Strong',
    routines: { 'Push Day': ['Barbell Bench Press'], 'Leg Day': ['Barbell Back Squat'] },
    weeks: [['Push Day', 'Leg Day'], ['Push Day']],
    started: false,
  });
  await page.goto('/app/routines');
  await showMyPrograms(page);
  // The card too, beside its name.
  await pressAtTheEnd(page, page.locator('.program-card .routine-card-name'));
  await expect(page.getByRole('heading', { level: 1, name: 'Zorp Strong' })).toBeVisible();

  // Nothing to tick off until somebody does it.
  const rows = page.locator('.program-row').filter({ has: page.locator('.program-row-open') });
  await expect(rows).toHaveCount(2);
  await expect(rows.locator('.program-mark')).toHaveCount(0);

  await pressAtTheEnd(page, rows.nth(1), -8); // the card's own edge, outside the row (Duet, 2027-01-01, R18)
  await expect(page.getByRole('heading', { level: 1, name: 'Leg Day' })).toBeVisible();
  await page.getByRole('button', { name: '← Program', exact: true }).click();
  await page.getByRole('button', { name: '← Programs' }).click();
  await expect(page.getByRole('region', { name: 'Programs' })).toBeVisible();

  await page.getByRole('button', { name: 'See program: Zorp Strong' }).click();
  await page.getByRole('button', { name: 'Start program' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start program' }).click();
  await expect(rows.locator('.program-mark')).toHaveCount(2);
  await pressAtTheEnd(page, rows.nth(1));
  await expect(page.getByRole('dialog', { name: 'Leg Day' })).toBeVisible();
});
