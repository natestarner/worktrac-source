import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, logSetAt, logSetButton, pickExercise, prCelebration, setStepperPair } from './support/exercises';
import { waitForOutboxDrain } from './support/offline';

// Duet's Round 2, 2026-12-25: numbers typed on Log were changed without a word (1,250 was saved as 1),
// and a missed lift got "New PR!". Real keystrokes, because a refused one never reaches `change`.
test.describe('Numbers typed on Log', () => {
  test('are saved as typed, or refused with the reason', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');

    const weight = page.getByRole('textbox', { name: 'Weight (lb)' });
    await weight.click();
    await weight.pressSequentially('1,250');
    await expect(weight).toHaveValue('1,250');
    const reps = page.getByRole('textbox', { name: 'Reps' });
    await reps.click();
    await expect(weight).toHaveValue('1250');

    // A letter leaves the number there, still selected, so the next digit replaces it.
    await reps.pressSequentially('x');
    await expect(page.getByText('Numbers only')).toBeVisible();
    await expect(reps).toHaveValue('8');
    await reps.pressSequentially('5');
    await expect(page.getByText('Numbers only')).toHaveCount(0);
    await reps.pressSequentially('.');
    await expect(page.getByText('Whole numbers only')).toBeVisible();
    await expect(reps).toHaveValue('5');

    await logSetButton(page).click();
    await dismissPrCelebration(page);
    await expect(page.getByText(/1,?250 lb × 5/).first()).toBeVisible();
  });

  test('typing over a number that was just tapped replaces it', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');
    const reps = page.getByRole('textbox', { name: 'Reps' });
    await expect(reps).toHaveValue('8');
    await reps.click();
    await reps.pressSequentially('5');
    await expect(reps).toHaveValue('5');
  });

  test('a lift of 0 reps stays in the list and is never a record', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');
    await logSetAt(page, 135, 5);

    await setStepperPair(page, 1000, 0);
    await expect(page.getByText(/This would be/)).toHaveCount(0);
    await logSetButton(page).click();
    await expect(page.getByText('Set 2', { exact: true })).toBeVisible();
    await expect(prCelebration(page)).toHaveCount(0);
    await waitForOutboxDrain(page);
    await expect(prCelebration(page)).toHaveCount(0);

    await page.getByRole('link', { name: 'PRs' }).click();
    await expect(page.getByText(/135 lb/).first()).toBeVisible();
    await expect(page.getByText(/1,?000/)).toHaveCount(0);
  });
});
