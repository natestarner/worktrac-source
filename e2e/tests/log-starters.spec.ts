import { test, expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { backToPicker, dismissPrCelebration, logSetButton, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// A brand-new person's Log page offers five pictured exercises under "Start with one of these"
// (components/log/starterExercises.js). Opening one is just looking: the list stays until a set is
// actually logged, which moves that exercise onto Previously Logged and retires the list.

const HEADING = 'Start with one of these';

// In order, by name. These are LIBRARY names, matched against the real seeded library here and
// nowhere else, so a migration that renames one fails this spec rather than quietly showing four.
const STARTERS = ['Push-up', 'Air Squat', 'Plank', 'Dumbbell Row', 'Barbell Bench Press'];

function starterRow(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function expectAllStarters(page: Page) {
  await expect(page.getByText(HEADING, { exact: true })).toBeVisible();
  const tops: number[] = [];
  for (const name of STARTERS) {
    await expect(starterRow(page, name)).toBeVisible();
    tops.push((await starterRow(page, name).boundingBox())!.y);
  }
  // Drawn in the listed order, top to bottom.
  expect([...tops].sort((a, b) => a - b)).toEqual(tops);
}

test.describe('Start with one of these', () => {
  test('offers all five, each pictured, and opening one does not add it', async ({ page, request }) => {
    await registerHousehold(page, request, 'Sam');
    await expectAllStarters(page);
    for (const name of STARTERS) {
      await expect(starterRow(page, name).locator('img')).toHaveAttribute('src', /\/exercise-images\/.+\.webp$/);
    }

    // The info button is search's preview: muscles and the how-to, without choosing the exercise.
    // Its name must not contain the exercise's (ExerciseSearchResults.jsx), so it is found on the row.
    await starterRow(page, 'Push-up').locator('xpath=..').getByRole('button', { name: 'Preview exercise' }).click();
    const sheet = page.getByRole('dialog', { name: 'Push-up' });
    await expect(sheet.getByText('Chest', { exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(logSetButton(page)).toHaveCount(0);

    // Opening it is just looking.
    await starterRow(page, 'Push-up').click();
    await expect(logSetButton(page)).toBeVisible();
    await backToPicker(page);
    await expectAllStarters(page);
    await expect(page.locator('.picker-chip')).toHaveCount(0);

    // Logging a set is what puts it on the list, and the starters go.
    await starterRow(page, 'Push-up').click();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await backToPicker(page);
    await expect(page.getByText(HEADING, { exact: true })).toHaveCount(0);
    await expect(page.getByText('Previously Logged', { exact: true })).toBeVisible();
    await expect(page.locator('.picker-chip', { hasText: 'Push-up' })).toBeVisible();
  });
});

// PARITY: the starters come from the exercise library this device already holds (warmed for
// offline), never a request of their own, so every mode shows the same five and opens the same
// screen. A branch on ctx.mode here would be a divergence for resilience.md's register.
forEachConnectivityMode<void>('a new person is offered the same five starters', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Sam');
    // Online, so the library is on the device before the mode starts.
    await expectAllStarters(page);
  },
  navigate: async (page) => {
    await page.getByRole('link', { name: 'Log', exact: true }).click();
  },
  act: async (page) => {
    await expectAllStarters(page);
    await starterRow(page, 'Plank').click();
  },
  assert: async (page) => {
    // Plank is a Time exercise: its own screen, with the Time field, not the starter list.
    await expect(logSetButton(page)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Time' })).toBeVisible();
    await backToPicker(page);
    await expectAllStarters(page);
  },
});
