import { expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, startNewRoutine } from './support/exercises';
import { goHardOffline, goOnline } from './support/offline';
import { chooseFromRoutineMenu, routineCard } from './support/routineCards';

// Share on a routine's own page (Nate, Dec 23), as well as in the card's ⋯ menu: the same sheet, the
// same link, and the same Stop sharing. The page itself opens offline (parity-routine-page), where
// Share is greyed out, being online-only.
const NAME = 'Zorp Page Share';

test('a routine is shared, and unshared, from its own page, with the same link as the menu', async ({ page, request, browser }) => {
  await registerHousehold(page, request, 'Pat');
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExerciseToRoutine(page, 'Barbell Bench Press');
  await page.getByRole('button', { name: 'Save routine' }).click();
  await routineCard(page, NAME).getByText(NAME, { exact: true }).click();
  await expect(page).toHaveURL(/\/app\/routines\/\d+$/);

  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: `Share ${NAME}` });
  const link = sheet.getByLabel('Routine link');
  await expect(link).toHaveText(/\/r\/[A-Za-z0-9]{10}$/);
  const url = await link.textContent();
  await sheet.getByRole('button', { name: 'Close' }).click();

  // Shared now, so the page says so, and offline it can't be pressed.
  const again = page.getByRole('button', { name: 'Share link', exact: true });
  await expect(again).toBeEnabled();
  await goHardOffline(page);
  await expect(again).toBeDisabled();
  await goOnline(page);
  await expect(again).toBeEnabled();

  await page.getByRole('button', { name: '← Routines' }).click();
  await chooseFromRoutineMenu(page, NAME, 'Share link\u2026');
  await expect(link).toHaveText(url!);
  await sheet.getByRole('button', { name: 'Close' }).click();

  await routineCard(page, NAME).getByText(NAME, { exact: true }).click();
  await again.click();
  await sheet.getByRole('button', { name: 'Stop sharing' }).click();
  await expect(page.getByText('Link turned off.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeVisible();

  // Whoever still has the old link is told, and has a way on instead of a dead end (Nate, 2026-12-26).
  const visitor = await browser.newContext({ baseURL: new URL(page.url()).origin, viewport: { width: 320, height: 568 } });
  const old = await visitor.newPage();
  await old.goto(url!.match(/\/r\/\w+$/)![0]);
  await expect(old.getByText("This link isn't active")).toBeVisible();
  await expect(old.getByRole('heading', { name: 'What is Huddle?' })).toBeVisible();
  expect(await old.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await old.getByRole('button', { name: 'Start free' }).click();
  await expect(old).toHaveURL(/\/register$/);
  await visitor.close();
});

// The message sat on top of Start and Edit, which a phone keeps in a bar at the bottom (Duet, 2026-12-25).
test("a message on a routine's page leaves Start and Edit uncovered on a phone", async ({ page, request }) => {
  // Short enough that the bar sticks to the bottom, as it does under a routine of a few exercises.
  await page.setViewportSize({ width: 390, height: 440 });
  await registerHousehold(page, request, 'Pat');
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExerciseToRoutine(page, 'Barbell Bench Press');
  await page.getByRole('button', { name: 'Save routine' }).click();
  await routineCard(page, NAME).getByText(NAME, { exact: true }).click();
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Stop sharing' }).click();

  const toast = page.getByText('Link turned off.', { exact: true });
  await expect(toast).toBeVisible();
  const bar = (await page.locator('.routine-page-bar').boundingBox())!;
  await expect
    .poll(async () => {
      const box = await toast.boundingBox();
      return box ? box.y + box.height : Infinity;
    })
    .toBeLessThanOrEqual(bar.y);
});
