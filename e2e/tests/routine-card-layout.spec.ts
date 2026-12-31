import { expect, Page, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExercisesToRoutine, startNewRoutine, tapCelebrationAway, tapLogSet } from './support/exercises';

const EXERCISES = [
  'Barbell Bench Press',
  'Dumbbell Overhead Press',
  'Barbell Back Squat',
  'Romanian Deadlift',
  'Leg Press',
  'Plank',
];

const next = (page: Page) => page.getByRole('button', { name: 'Next exercise' });
const pictures = (page: Page) => page.getByTestId('routine-pills');

async function startRoutine(page: Page) {
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Long Day');
  await addExercisesToRoutine(page, EXERCISES);
  await page.getByRole('button', { name: 'Save routine' }).click();
  await page.getByRole('button', { name: /^Start / }).click();
  await expect(page.getByText(`1 of ${EXERCISES.length}`, { exact: true })).toBeVisible();
}

// Pixels jsdom cannot see: there is one Next at every size, nothing is wider than the screen, and the
// row of pictures follows the routine.
test('the routine card fits every size, with one Next', async ({ page, request }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await registerHousehold(page, request, 'Layout');
  await startRoutine(page);

  for (const [width, height] of [[320, 640], [375, 667], [402, 874], [874, 402], [834, 1194], [1440, 900]]) {
    await test.step(`${width}x${height}`, async () => {
      await page.setViewportSize({ width, height });
      await expect(next(page)).toHaveCount(1);
      const inBar = page.getByRole('region', { name: 'Workout in progress' }).getByRole('button', { name: 'Next exercise' });
      await expect(inBar).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

      // The weight and the reps never run into each other or out of their card.
      const card = (await page.locator('.log-entry-card').boundingBox())!;
      const boxes = await page.locator('.log-entry-card .stepper-controls').evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect()).map(({ left, right, top, bottom }) => ({ left, right, top, bottom })),
      );
      for (const box of boxes) {
        expect(box.left).toBeGreaterThanOrEqual(card.x);
        expect(box.right).toBeLessThanOrEqual(card.x + card.width);
      }
      if (boxes.length === 2) {
        const [a, b] = boxes;
        expect(a.right <= b.left || a.bottom <= b.top).toBe(true);
      }
    });
  }

  // A phone on its side, mid-workout: the rest clock, Next and End workout share the bar, and the
  // exercise's name still has room.
  await tapLogSet(page);
  await tapCelebrationAway(page, { nice: true });
  for (const [width, height] of [[667, 375], [874, 402]]) {
    await page.setViewportSize({ width, height });
    const bar = page.getByRole('region', { name: 'Workout in progress' });
    await expect(bar.getByRole('button', { name: 'Next exercise' })).toBeInViewport({ ratio: 1 });
    await expect(bar.getByRole('button', { name: 'End workout' })).toBeInViewport({ ratio: 1 });
    expect((await bar.getByRole('button', { name: 'Open this exercise' }).boundingBox())!.width).toBeGreaterThan(150);
  }

  await page.setViewportSize({ width: 402, height: 874 });
  for (let i = 1; i < EXERCISES.length; i += 1) {
    await next(page).click();
    await expect(page.getByText(`${i + 1} of ${EXERCISES.length}`, { exact: true })).toBeVisible();
  }
  await expect(pictures(page).getByRole('button', { name: 'Plank', exact: true })).toBeInViewport({ ratio: 0.99 }); // iPhone Safari scrolls to within a fraction of a pixel
});
