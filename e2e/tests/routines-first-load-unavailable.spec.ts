import { test, expect } from '@playwright/test';
import { loginAs, registerHousehold } from './support/auth';
import { addExerciseToRoutine } from './support/exercises';
import { failNetwork } from './support/faults';

// A device that has never held this person's routines signs in while every routines request
// fails (lie-fi: a gym basement, a struggling backend). The Routines tab used to say "No routines
// yet." and the Log page "create a routine" -- to somebody with routines. Both must say routines
// need a connection the first time instead, keyed on the read's own state (resilience.md's
// register), and show the routines once they can download.
//
// A second device, not the one that built the routine: the first already holds the list, and a
// device that has ever held it shows what it holds (the ordinary offline case).
const ROUTINES = /\/api\/people\/\d+\/routines$/;
const NEED = 'Routines need a connection the first time.';

test('routines on a new device with none held say they need a connection, never "no routines"', async ({ page, request, browser }) => {
  const email = await registerHousehold(page, request, 'Sloane');
  await page.getByRole('link', { name: 'Routines' }).click();
  await page.getByRole('button', { name: 'New routine' }).click();
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
  await addExerciseToRoutine(page, 'Barbell Bench Press');
  await page.getByRole('button', { name: 'Save routine' }).click();
  await expect(page.getByRole('button', { name: 'Start routine' })).toBeVisible();

  const device = await browser.newContext();
  const other = await device.newPage();
  const routines = await failNetwork(other, ROUTINES);
  await loginAs(other, email, 'password123');
  await expect.poll(() => routines.count()).toBeGreaterThan(0);

  // The Log page's prompt.
  await expect(other.getByText(NEED, { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(other.getByRole('button', { name: 'create a routine' })).toHaveCount(0);

  // The Routines tab.
  await other.getByRole('link', { name: 'Routines' }).click();
  await expect(other.getByText(NEED, { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(other.getByText('No routines yet.')).toHaveCount(0);

  // Routines can download again: the routine appears, and the message goes.
  routines.stop();
  await other.reload();
  await expect(other.getByText('Push Day', { exact: true })).toBeVisible();
  await expect(other.getByText(NEED, { exact: true })).toHaveCount(0);
  await device.close();
});
