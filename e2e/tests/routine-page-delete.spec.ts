import { expect, test, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, startNewRoutine } from './support/exercises';
import { goHardOffline, goOnline } from './support/offline';
import { openRoutineMenu, routineCard, routineMenuItem, routineNames } from './support/routineCards';

// Delete on a routine's own page (Nate, 2026-12-28): the card's own ⋯ menu, at the top of the page.
async function makeRoutine(page: Page, name: string) {
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill(name);
  await addExerciseToRoutine(page, 'Barbell Bench Press');
  await page.getByRole('button', { name: 'Save routine' }).click();
  await expect(routineCard(page, name)).toBeVisible();
}

async function deleteFromPage(page: Page, name: string) {
  await routineMenuItem(await openRoutineMenu(page, name), 'Delete').click();
  await page.getByRole('dialog', { name: `Delete "${name}"?` }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Routine deleted', { exact: true })).toBeVisible();
}

test('a routine is deleted from its own page, which goes back to the list it was opened from', async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await registerHousehold(page, request, 'Pat');
  await page.getByRole('link', { name: 'Routines' }).click();
  await makeRoutine(page, 'Zorp Legs');
  await makeRoutine(page, 'Zorp Push');
  await makeRoutine(page, 'Zorp Pull');

  await routineCard(page, 'Zorp Push').getByRole('button', { name: 'Zorp Push', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/routines\/\d+$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  // With no signal it can't be pressed, and says why.
  await goHardOffline(page);
  const menu = await openRoutineMenu(page, 'Zorp Push');
  await expect(routineMenuItem(menu, 'Delete')).toBeDisabled();
  await expect(menu.getByText('Deleting a routine needs a connection.')).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await goOnline(page);

  await deleteFromPage(page, 'Zorp Push');
  await expect(page).toHaveURL(/\/app\/routines$/);
  await expect.poll(() => routineNames(page)).toEqual(['Zorp Pull', 'Zorp Legs']);

  // From its progress, Back would be more of the routine that has gone, so it goes to Routines.
  await routineMenuItem(await openRoutineMenu(page, 'Zorp Legs'), 'View progress').click();
  await page.getByRole('button', { name: 'Open this routine' }).click();
  await deleteFromPage(page, 'Zorp Legs');
  await expect(page).toHaveURL(/\/app\/routines$/);
  await expect.poll(() => routineNames(page)).toEqual(['Zorp Pull']);

  // Opened from the Log page: back there.
  await page.getByLabel('Sections').getByRole('link', { name: 'Log' }).click();
  await routineCard(page, 'Zorp Pull').getByRole('button', { name: 'Zorp Pull', exact: true }).click();
  await deleteFromPage(page, 'Zorp Pull');
  await expect(page).toHaveURL(/\/app\/log$/);
  await expect(routineCard(page, 'Zorp Pull')).toHaveCount(0);
});
