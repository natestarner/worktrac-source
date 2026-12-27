import { expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { logSetButton } from './support/exercises';

// Pictures on your own exercise, end to end: the suggested drawing is saved by just pressing Add, and
// tapping it later changes it, on the screen at once and on the server.
test('a suggested picture is saved, then changed from the About sheet', async ({ page, request }) => {
  await registerHousehold(page, request, 'Pim');
  await page.getByRole('button', { name: '+ Add your own exercise' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Exercise name').fill('Strict form barbell squat');
  await expect(dialog.getByRole('button', { name: 'Picture', exact: true })).toHaveAccessibleDescription(
    'Barbell Back Squat Suggested from the name',
  );
  await dialog.getByRole('button', { name: 'Add', exact: true }).last().click();

  await expect(logSetButton(page)).toBeVisible();
  const picture = page.locator('.exercise-detail-picture .exercise-thumb img');
  await expect(picture).toHaveAttribute('src', '/exercise-images/barbell-back-squat.webp');

  await page.locator('.exercise-detail-picture').click();
  // Changing it needs the synced exercise; until then the button is aria-disabled, which click waits out.
  const change = dialog.getByRole('button', { name: 'Change picture' });
  await change.click();
  await dialog.getByPlaceholder('Search pictures').fill('goblet');
  const saved = page.waitForResponse((r) => r.url().endsWith('/picture') && r.request().method() === 'PUT');
  await dialog.getByRole('button', { name: 'Dumbbell Goblet Squat', exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(change.locator('img')).toHaveAttribute('src', '/exercise-images/dumbbell-goblet-squat.webp');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(picture).toHaveAttribute('src', '/exercise-images/dumbbell-goblet-squat.webp');

  // Kept on the SERVER, which every other device reads. Asked directly rather than by reloading: the
  // catalog cache is written to the device at most once a second, so a reload inside that window shows
  // the copy from before (exercise-load-type.spec.ts, the same accepted gap).
  const { apiUrl } = await (await page.request.get('/config.json')).json();
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const rows = await (await page.request.get(`${apiUrl}/api/exercises`, { headers: { Authorization: `Bearer ${token}` } })).json();
  expect(rows.find((r: { name: string }) => r.name === 'Strict form barbell squat').imageKey).toBe('dumbbell-goblet-squat');
});
