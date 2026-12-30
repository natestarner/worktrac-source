import { expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { backToPicker, logSetAt, logSetButton, pickExercise } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { addPerson, switchToPerson } from './support/people';

// "Working out now" on Log: what the others on this phone have open, read from this device, so it is the same in every
// mode. Two people taking turns on one exercise never see their own screen change, whatever the other does.

const BENCH = 'Barbell Bench Press';
const SQUAT = 'Barbell Back Squat';

forEachConnectivityMode<void>('Join in opens the exercise somebody else has open, and taking turns stays put', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Maya');
    await addPerson(page, 'Chris');
    await switchToPerson(page, 'Maya');
  },
  act: async (page) => {
    await pickExercise(page, BENCH);
    await logSetAt(page, 135, 5);
    await switchToPerson(page, 'Chris');
    await page.getByRole('button', { name: `Join in: ${BENCH}, Maya` }).click();
  },
  assert: async (page) => {
    const now = page.getByRole('region', { name: 'Working out now' });
    // Chris's own screen, with none of Maya's numbers.
    await expect(page).toHaveURL(/\/app\/log\/exercise\//);
    await expect(page.locator('#main-content')).not.toContainText('135');
    await logSetAt(page, 65, 8);
    const bench = page.url();

    // Maya moves on; Chris comes back to the bench, as it was.
    await switchToPerson(page, 'Maya');
    await backToPicker(page);
    await expect(now).toHaveCount(0);
    await pickExercise(page, SQUAT);
    await logSetAt(page, 185, 5);
    await switchToPerson(page, 'Chris');
    await expect(page).toHaveURL(bench);
    await expect(logSetButton(page)).toBeVisible();
    await expect(now).toHaveCount(0);

    // Only "← Log" says what Maya went on to.
    await backToPicker(page);
    await expect(now.getByRole('button')).toHaveCount(1);
    await expect(now.getByRole('button', { name: `Join in: ${SQUAT}, Maya` })).toBeVisible();
  },
});

// Maya scrolls to reach Log set, then hands the phone over: Chris's Log page starts at its top, where the card is.
test.describe('on a small phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('the card is on screen when the phone is handed over from further down', async ({ page, request }) => {
    await registerHousehold(page, request, 'Maya');
    await addPerson(page, 'Chris');
    await switchToPerson(page, 'Maya');
    await pickExercise(page, BENCH);
    await logSetAt(page, 135, 5);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(60);
    await switchToPerson(page, 'Chris');
    await expect(page.getByRole('button', { name: `Join in: ${BENCH}, Maya` })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});
