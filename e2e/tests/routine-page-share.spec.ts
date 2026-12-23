import { expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, startNewRoutine } from './support/exercises';
import { goHardOffline, goOnline } from './support/offline';
import { chooseFromRoutineMenu, routineCard } from './support/routineCards';

// Share on a routine's own page (Nate, Dec 23), as well as in the card's ⋯ menu: the same sheet, the
// same link, and the same Stop sharing. The page itself opens offline (parity-routine-page), where
// Share is greyed out, being online-only.
const NAME = 'Zorp Page Share';

test('a routine is shared, and unshared, from its own page, with the same link as the menu', async ({ page, request }) => {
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
  // SHOT
});
