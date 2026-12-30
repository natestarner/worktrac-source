import { test, expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { STARTERS_HEADING, backToPicker, dismissPrCelebration, logSetButton, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// A brand-new person's Log page offers five pictured exercises under "Or start with one exercise"
// (components/log/starterExercises.js). Opening one is just looking. Logging a set moves that exercise
// onto Previously Logged, and the other ideas stay below it ("Try one of these") until the person has
// five of their own.

const MORE_HEADING = 'Try one of these';

// In order, by name. These are LIBRARY names, matched against the real seeded library here and
// nowhere else, so a migration that renames one fails this spec rather than quietly showing four. (The empty PRs
// page's six are these and 'Barbell Back Squat', all counted in the last test here.)
const STARTERS = ['Push-up', 'Air Squat', 'Plank', 'Dumbbell Row', 'Barbell Bench Press'];

function starterRow(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function expectAllStarters(page: Page) {
  await expect(page.getByText(STARTERS_HEADING)).toBeVisible();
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

    // Logging a set is what puts it on the list, with the other four still offered below it.
    await starterRow(page, 'Push-up').click();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await backToPicker(page);
    await expect(page.getByText(STARTERS_HEADING)).toHaveCount(0);
    await expect(page.getByText('Previously Logged', { exact: true })).toBeVisible();
    await expect(page.locator('.picker-chip', { hasText: 'Push-up' })).toBeVisible();
    await expect(page.getByText(MORE_HEADING, { exact: true })).toBeVisible();
    await expect(starterRow(page, 'Push-up')).toHaveCount(1); // the chip, not offered a second time
    for (const name of STARTERS.slice(1)) await expect(starterRow(page, name)).toBeVisible();

    // The ideas go with the fifth exercise, not before.
    for (const name of STARTERS.slice(1)) {
      await expect(page.getByText(MORE_HEADING, { exact: true })).toBeVisible();
      await starterRow(page, name).click();
      await tapLogSet(page);
      await dismissPrCelebration(page);
      await backToPicker(page);
      await expect(page.locator('.picker-chip', { hasText: name })).toBeVisible();
    }
    await expect(page.getByText(MORE_HEADING, { exact: true })).toHaveCount(0);
  });

  // Lower's burn-in caught this (2026-12-14): the set was still on its way when Sam went back, so
  // the list's refresh on the way back was answered before the set existed, and that empty answer
  // stood for the list's whole minute of freshness, starters and all. The set's own save must
  // refresh the list. Held here so it is certain, not a matter of a slow server.
  test('a first set still saving when you go back joins the list once it lands', async ({ page, request }) => {
    await registerHousehold(page, request, 'Sam');
    await expectAllStarters(page);

    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/live-sets', async (route) => {
      await held;
      await route.continue();
    });

    await starterRow(page, 'Push-up').click();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    const listAnswered = page.waitForResponse((r) => /\/api\/people\/\d+\/exercises$/.test(new URL(r.url()).pathname));
    await backToPicker(page);
    await listAnswered; // the refresh on the way back, answered before the set reached the server
    await expect(page.getByText(STARTERS_HEADING)).toBeVisible();

    release();
    await expect(page.getByText('Previously Logged', { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.picker-chip', { hasText: 'Push-up' })).toBeVisible();
    await expect(page.getByText(STARTERS_HEADING)).toHaveCount(0);
    await page.unroute('**/live-sets');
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

test('the empty PRs page has all six', async ({ page, request }) => {
  await registerHousehold(page, request, 'Sam');
  await page.getByRole('link', { name: 'PRs' }).click();
  await expect(page.locator('.first-pick li')).toHaveText([
    'Push-up', 'Air Squat', 'Dumbbell Row', 'Barbell Bench Press', 'Plank', 'Barbell Back Squat',
  ]);
});
