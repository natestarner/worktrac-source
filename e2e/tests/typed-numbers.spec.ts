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
    const reps = page.getByRole('textbox', { name: 'Reps' });
    // The numbers are filled in once the exercise's history is read; typing before that leaves Reps blank.
    await expect(reps).toHaveValue('8');
    await weight.click();
    await weight.pressSequentially('1,250');
    await expect(weight).toHaveValue('1,250');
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

  // Typed before last time had loaded, the weight left Reps at a dash for good and Log set saved 8.
  test('a weight typed before last time has loaded never logs reps that are not on screen', async ({ page, request }) => {
    // Both places last time comes from: the exercise's summary, and History. Held from the start, so
    // nothing on the device has the answer either.
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/api\/people\/.*\/(summary|history)\b/, async (route) => { await held; await route.fallback(); });
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');
    const weight = page.getByRole('textbox', { name: 'Weight (lb)' });
    await weight.fill('140');
    await weight.press('Enter');
    await expect(weight).toHaveValue('140');
    await expect(page.getByRole('button', { name: 'Log set' })).toBeDisabled();
    release();
    await expect(page.getByRole('textbox', { name: 'Reps' })).toHaveValue('8');
    await expect(weight).toHaveValue('140');
    await logSetButton(page).click();
    await dismissPrCelebration(page);
    await expect(page.getByText('140 lb × 8').first()).toBeVisible();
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
