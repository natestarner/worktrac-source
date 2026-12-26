import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, dismissPrCelebration, pickExercise, tapLogSet, logSetButton, searchTrigger, startNewRoutine } from './support/exercises';

// Following a routine doesn't lock you into it: you can back out to the exercise picker,
// log something not on the routine, and then resume the routine at the same position --
// it never restarts from exercise #1 just because you stepped away from it.
test.describe('Routine interrupted by off-routine logging', () => {
  test('backing out to log an unrelated exercise preserves routine position for resuming', async ({ page, request }) => {
    await registerHousehold(page, request, 'Drew');

    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, 'Barbell Bench Press');
    await addExerciseToRoutine(page, 'Dumbbell Overhead Press');
    await page.getByRole('button', { name: 'Save routine' }).click();

    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page).toHaveURL(/\/app\/log/);
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
    await expect(logSetButton(page)).toBeVisible();

    // Back out to the picker -- routine position must survive being on the picker screen.
    await page.getByRole('button', { name: '← Log' }).click();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();

    // Log a set for an exercise that isn't part of the routine at all (search for it).
    await pickExercise(page, 'Barbell Back Squat');
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible(); // routine banner still shows, unmoved
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1')).toBeVisible();

    // Resume the routine by jumping to its second exercise via the progress chips --
    // it should not have reset back to the first exercise because of the detour.
    await page.getByRole('button', { name: 'Dumbbell Overhead Press' }).click();
    await expect(page.getByText('2 of 2', { exact: true })).toBeVisible();

    // The off-routine squat is not credited to either step, so both count as skipped. It did start
    // a workout, and "End routine only" leaves that running, on the exercise in front of you.
    await page.getByRole('button', { name: 'End routine' }).click();
    const ask = page.getByRole('dialog', { name: 'End Push Day?' });
    await expect(ask.getByText('0 of 2 done · 2 skipped', { exact: true })).toBeVisible();
    await ask.getByRole('button', { name: 'End routine only' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('2 of 2', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Workout in progress')).toBeVisible();
    await expect(logSetButton(page)).toBeVisible();
  });

  // Next is in reach from anywhere on the page, so it was tapped from far down one exercise and the next
  // opened part way down (Duet, 2026-12-25).
  test('Next opens the next exercise at its top', async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 500 });
    await registerHousehold(page, request, 'Drew');
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, 'Barbell Bench Press');
    await addExerciseToRoutine(page, 'Dumbbell Overhead Press');
    await page.getByRole('button', { name: 'Save routine' }).click();
    await page.getByRole('button', { name: /^Start / }).click();
    await expect(logSetButton(page)).toBeVisible();

    await page.evaluate(() => window.scrollTo(0, 300));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    await page.getByRole('button', { name: /^Next/ }).click();
    await expect(page.getByText('2 of 2', { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });

  // Both routine controls have to work from the PICKER, not just from an open exercise screen.
  // The nav button used to be hidden there (a condition inherited from when it lived inside
  // ExerciseDetail), so backing out left the card showing a position with no way to move it.
  test('the routine controls work from the exercise picker, with no exercise open', async ({ page, request }) => {
    await registerHousehold(page, request, 'Sasha');

    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, 'Barbell Bench Press');
    await addExerciseToRoutine(page, 'Dumbbell Overhead Press');
    await page.getByRole('button', { name: 'Save routine' }).click();

    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();

    // Back out to the picker, then advance the routine from there -- no exercise open.
    await page.getByRole('button', { name: '← Log' }).click();
    await expect(searchTrigger(page)).toBeVisible(); // on the picker
    await page.getByRole('button', { name: 'Next exercise' }).click();
    await expect(page.getByText('2 of 2', { exact: true })).toBeVisible();

    // Advancing from the picker opens the step it moved to, rather than leaving you on the picker
    // wondering whether the tap did anything.
    await expect(logSetButton(page)).toBeVisible();

    // ...and the early exit is reachable from the picker too.
    await page.getByRole('button', { name: '← Log' }).click();
    await page.getByRole('button', { name: 'End routine' }).click();
    await page.getByRole('dialog', { name: 'End Push Day?' }).getByRole('button', { name: 'End routine', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('2 of 2', { exact: true })).toHaveCount(0);
  });
});
