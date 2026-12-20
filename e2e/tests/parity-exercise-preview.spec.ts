import { Page, expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, logSetAt, routineBuilder, routinePicker, pickExercise, closeSearch, searchFor, searchScreen, searchField } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// "Preview exercise": an exercise's muscles (and how-to video, where it has one) BEFORE choosing
// it, from the picker's search, History's and PRs' per-exercise menu, and the routine editor.
// components/exercise/ExercisePreview.jsx.
//
// PARITY for the picker, where it matters most (an unfamiliar exercise found by searching the
// whole library): everything comes from the cached catalog, so every mode shows the same muscles
// and no mode chooses the exercise. If an assertion ever needs to branch on ctx.mode, that is a
// divergence for resilience.md's register, not an `if`.

const EXERCISE = 'Barbell Bench Press';

// The search result row and its preview button share a wrapper; the button's name never contains
// the exercise's (ExerciseSearchResults.jsx explains why), so it is found through its row.
function previewButtonFor(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true }).locator('xpath=..').getByRole('button', { name: 'Preview exercise' });
}

async function expectBenchMuscles(scope: ReturnType<Page['getByRole']>) {
  await expect(scope.getByText('Primary muscles')).toBeVisible();
  await expect(scope.getByText('Chest', { exact: true })).toBeVisible();
  await expect(scope.getByText('Triceps', { exact: true })).toBeVisible();
}

forEachConnectivityMode<void>('previewing a search result shows its muscles without choosing it', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Kenmare');
    // Warm the catalog while online, as any device that has opened the picker has.
    await searchFor(page, EXERCISE);
    await expect(page.getByRole('button', { name: EXERCISE, exact: true })).toBeVisible();
    await closeSearch(page);
  },
  navigate: async () => {},
  act: async (page) => {
    await searchFor(page, EXERCISE);
    await previewButtonFor(page, EXERCISE).click();
  },
  assert: async (page) => {
    const sheet = page.getByRole('dialog', { name: EXERCISE });
    await expect(sheet).toBeVisible();
    await expectBenchMuscles(sheet);
    // A preview is not an edit: nothing here changes what the exercise works.
    await expect(sheet.getByRole('button', { name: 'Add muscles worked' })).toHaveCount(0);

    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);
    // Still searching (back on the search screen it opened from): previewing did not choose the
    // exercise.
    await expect(searchScreen(page)).toBeVisible();
    await expect(searchField(page)).toHaveValue(EXERCISE);
    await expect(page.getByRole('button', { name: 'Log set' })).toHaveCount(0);
    // Leave the picker as found: the harness ends on the tab bar.
    await closeSearch(page);
  },
});

test.describe('previewing an exercise from elsewhere', () => {
  test('History’s per-exercise menu opens its muscles', async ({ page, request }) => {
    await registerHousehold(page, request, 'Dingle');
    await pickExercise(page, EXERCISE);
    await logSetAt(page, 135, 5);
    await page.getByRole('link', { name: 'History' }).click();

    await page.getByRole('button', { name: `View options for ${EXERCISE}` }).first().click();
    await page.getByRole('button', { name: 'About this exercise' }).click();

    // The menu gives way to the sheet: one dialog at a time.
    const sheet = page.getByRole('dialog', { name: EXERCISE });
    await expect(sheet).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expectBenchMuscles(sheet);
  });

  test('PRs’ per-exercise menu opens its muscles', async ({ page, request }) => {
    await registerHousehold(page, request, 'Cobh');
    await pickExercise(page, EXERCISE);
    await logSetAt(page, 135, 5);
    await page.getByRole('link', { name: 'PRs' }).click();

    await page.getByTestId('pr-row').filter({ hasText: EXERCISE }).first().click();
    await page.getByRole('button', { name: 'About this exercise' }).click();

    const sheet = page.getByRole('dialog', { name: EXERCISE });
    await expect(sheet).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expectBenchMuscles(sheet);
  });

  test('the routine builder shows it from the add screen and from a step, and keeps the routine', async ({ page, request }) => {
    await registerHousehold(page, request, 'Athy');
    await page.getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: 'New routine' }).click();
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, 'Barbell Overhead Press');

    // From the add screen: a sheet over it, and closing the sheet leaves the search and the ticks.
    await routineBuilder(page).getByRole('button', { name: 'Add exercises' }).click();
    const picker = routinePicker(page);
    const field = picker.getByPlaceholder('Search all exercises');
    await field.fill(EXERCISE);
    const row = picker.getByRole('button', { name: EXERCISE, exact: true });
    await row.click();
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    await previewButtonFor(page, EXERCISE).click();
    const sheet = page.getByRole('dialog', { name: EXERCISE });
    await expectBenchMuscles(sheet);
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(field).toHaveValue(EXERCISE);
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    // Untick and leave: previewing adds nothing.
    await row.click();
    await picker.getByRole('button', { name: 'Cancel', exact: true }).click();

    // From a step: its sheet opens the same About sheet in its place, and closing About goes back to
    // the step's sheet (Nate, Dec 11: it used to close the step too).
    const builder = routineBuilder(page);
    await builder.getByRole('button', { name: 'Details: Barbell Overhead Press (1 of 1)' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'About this exercise' }).click();
    const stepSheet = page.getByRole('dialog', { name: 'Barbell Overhead Press' });
    await expect(stepSheet.getByText('Primary muscles')).toBeVisible();
    await stepSheet.getByRole('button', { name: 'Close' }).click();
    await expect(stepSheet.getByRole('button', { name: 'About this exercise' })).toBeVisible();
    await stepSheet.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(stepSheet).toHaveCount(0);
    await expect(page.getByPlaceholder('Routine name (e.g. Push Day)')).toHaveValue('Push Day');

    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByText('Push Day', { exact: true })).toBeVisible();
    await expect(page.getByRole('img', { name: '1 exercise: Barbell Overhead Press' })).toBeVisible();
  });
});
