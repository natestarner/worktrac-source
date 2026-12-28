import { expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { backToPicker, dismissPrCelebration, intoNextWorkout, logSetAt, pickExercise, prCelebration, setStepper, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// PARITY spec: on an assisted machine the number is help, so less of it is the record (V188). The sets logged
// before the server knows them have to be marked by the device, which is what the degraded modes prove.

const MACHINE = 'Assisted Pull-up Machine';

forEachConnectivityMode<void>('an assisted machine celebrates less help, never more', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Marlow');
    await pickExercise(page, MACHINE);
    await expect(page.getByRole('textbox', { name: 'Help (lb)' })).toBeVisible();
    await expect(page.getByText('Enter 0 for no help', { exact: true })).toBeVisible();
    await logSetAt(page, 60, 8);
    // The set to beat is an earlier workout's: a first workout is quiet (first-time-celebration.spec.ts).
    await intoNextWorkout(page, MACHINE, '60lb×8');
    await backToPicker(page);
  },
  navigate: async (page) => {
    await pickExercise(page, MACHINE);
  },
  act: async (page) => {
    // More help, and more reps with it, is not a better set.
    await setStepper(page, 'Weight', 100);
    await setStepper(page, 'Reps', 12);
    await tapLogSet(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
    await expect(prCelebration(page)).toHaveCount(0);

    await setStepper(page, 'Weight', 40);
    await setStepper(page, 'Reps', 5);
    await expect(page.getByText('This would be a Least help PR')).toBeVisible();
    await tapLogSet(page);
    await expect(prCelebration(page)).toContainText('Least help');
    await expect(prCelebration(page)).toContainText('20 lb less help');
    await dismissPrCelebration(page);
  },
  assert: async (page) => {
    await page.getByRole('link', { name: 'PRs' }).click();
    const row = page.getByTestId('pr-row').first();
    await expect(row).toContainText('40 lb');
    await expect(row).toContainText('of help × 5');
  },
});
