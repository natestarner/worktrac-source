import { expect, test, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';

// A review taller than the screen (hands-on regression, 2026-12-28): turning the wheel over its list did nothing,
// and Save was below the bottom of the window. The page scrolls, and Save stays on screen all the way.
// Pure layout: nothing here touches the network, so it is the same in every connectivity mode.

const NAME = 'Zorp Long Review';
const EXERCISES = ['Barbell Bench Press', 'Barbell Row', 'Push-up', 'Plank', 'Air Squat', 'Bulgarian Split Squat', 'Pull-up', 'Lat Pulldown', 'Leg Press'];
const SIZES = [
  { width: 395, height: 687 },
  { width: 320, height: 568 },
];

const review = (page: Page) => page.getByRole('region', { name: 'Routine review' });

test('a review longer than the screen scrolls from its list, with Save always in reach', async ({ page, request, browserName }) => {
  await page.setViewportSize(SIZES[0]);
  const email = await registerHousehold(page, request, 'Petra');
  await setEarlyAccess(request, email, 'timed_routines');
  await page.reload();
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  const builder = routineBuilder(page);
  await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExercisesToRoutine(page, EXERCISES);
  await builder.getByRole('switch', { name: 'Timed' }).check();
  await builder.getByRole('button', { name: 'Save routine' }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);

  await page.getByRole('button', { name: /^Start / }).click();
  const player = page.getByRole('region', { name: 'Routine player' });
  await player.getByRole('button', { name: 'Skip step' }).click();
  await expect(player.getByRole('heading', { name: EXERCISES[0] })).toBeVisible();
  await player.getByRole('button', { name: /continue to/i }).click();
  await player.getByRole('button', { name: 'End', exact: true }).click();
  await page.getByRole('dialog', { name: `End ${NAME}?` }).getByRole('button', { name: 'End' }).click();
  await expect(review(page)).toBeVisible();

  const save = review(page).getByRole('button', { name: 'Save', exact: true });
  const discard = review(page).getByRole('button', { name: 'Discard this routine' });
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(save).toBeInViewport({ ratio: 0.99 });

    // The pointer is on the list, where a hand would leave it. Playwright has no wheel in mobile WebKit,
    // so there the page is scrolled and only the bar is checked.
    if (browserName === 'chromium') {
      await page.mouse.move(size.width / 2, size.height / 2);
      await page.mouse.wheel(0, 3000);
    } else {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    }
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(save).toBeInViewport({ ratio: 0.99 });
    // The end of the list clears the bar.
    await expect
      .poll(async () => {
        const last = await discard.boundingBox();
        const bar = await review(page).locator('.review-bar').boundingBox();
        return bar!.y - (last!.y + last!.height);
      })
      .toBeGreaterThanOrEqual(0);
  }
});
