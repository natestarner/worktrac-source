import { Page, expect } from '@playwright/test';
import { logSetButton } from './support/exercises';
import { registerHousehold } from './support/auth';
import { forEachConnectivityMode } from './support/parity';

// PARITY spec: adding your own exercise with a picture chosen for it, across online / lie-fi /
// hard-offline / pinned-offline. The create is a durable write, so the picture must show from the temp
// row before it syncs and ride in the queued create. A simple icon rather than a drawing, because an
// icon has no file: it must look the same with no signal (a drawing never shown on this device is
// ExerciseThumb's registered dumbbell).

const EXERCISE = 'Strict Form Barbell Squat';

async function serverPictureOf(page: Page, name: string) {
  return page.evaluate(async (exerciseName) => {
    const { apiUrl } = await (await fetch('/config.json')).json();
    const token = localStorage.getItem('workout-tracker-token');
    const rows = await (await fetch(`${apiUrl}/api/exercises`, { headers: { Authorization: `Bearer ${token}` } })).json();
    return rows.find((r: { name: string }) => r.name === exerciseName)?.imageKey ?? null;
  }, name);
}

forEachConnectivityMode<void>('your own exercise keeps the picture you picked', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Dingle');
  },
  act: async (page) => {
    await page.getByRole('button', { name: '+ Add your own exercise' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('Exercise name').fill(EXERCISE);
    const picture = dialog.getByRole('button', { name: 'Picture', exact: true });
    await expect(picture).toHaveAccessibleDescription('Barbell Back Squat Suggested from the name');
    await picture.click();
    await dialog.getByRole('button', { name: 'Kettlebell', exact: true }).click();
    // Back on the form with everything typed still there, and no longer called a suggestion.
    await expect(picture).toHaveAccessibleDescription('Kettlebell');
    await expect(dialog.getByPlaceholder('Exercise name')).toHaveValue(EXERCISE);
    await dialog.getByRole('button', { name: 'Add', exact: true }).last().click();
  },
  assert: async (page) => {
    await expect(logSetButton(page)).toBeVisible();
    await expect(page.locator('.exercise-detail-picture .exercise-thumb')).toHaveAttribute('data-thumb', 'icon');
  },
  afterReconnect: async (page) => {
    await expect.poll(() => serverPictureOf(page, EXERCISE)).toBe('icon-kettlebell');
    // And the screen now reads the server's row, showing the same.
    await expect(page.locator('.exercise-detail-picture .exercise-thumb')).toHaveAttribute('data-thumb', 'icon');
  },
});
