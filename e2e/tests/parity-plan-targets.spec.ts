import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, endWorkout, logSetAt, pickExercise, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { call, signedIn } from './support/programs';

// A shared routine's sets and reps are the Target of whoever added it (Nate, 2026-12-28), and Log starts at what they
// did last time, or at the plan's reps the first time. Never the sharer's weight. Adding one is online-only, so it is
// added first; everything after reads the lists on the device.

const NAME = 'Zorp Strength';
const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';
const weight = (page: Page) => page.getByRole('textbox', { name: /^Weight \(/ });
const reps = (page: Page) => page.getByRole('textbox', { name: /^Reps/ });
const picture = (page: Page, name: string) => page.getByTestId('routine-pills').getByRole('button', { name: new RegExp(`^${name}`) });

forEachConnectivityMode<void>('a routine added from a link has its sets and reps as the target, in every mode', {
  async setup(page, request) {
    // Pat's, from another device.
    const device = await page.context().browser()!.newContext();
    const sharer = await device.newPage();
    await registerHousehold(sharer, request, 'Pat');
    const pat = await signedIn(sharer, request);
    const [{ id: personId }] = await call(request, pat, 'get', '/api/people');
    const catalog: { id: number; name: string }[] = await call(request, pat, 'get', '/api/exercises');
    const step = (name: string, targetWeight: number, targetReps: number, targetRepsMax: number, targetSetCount: number) =>
      ({ exerciseId: catalog.find((e) => e.name === name)!.id, targetWeight, targetUnit: 'lb', targetReps, targetRepsMax, targetSets: [], targetSetCount });
    const routine = await call(request, pat, 'post', `/api/people/${personId}/routines`, {
      name: NAME, exercises: [step(BENCH, 135, 6, 8, 4), step(PRESS, 40, 12, 15, 2)],
    });
    const { code } = await call(request, pat, 'post', `/api/people/${personId}/routines/${routine.id}/share?targets=true`);
    await device.close();

    // Fran has benched before, and never done the other one.
    await registerHousehold(page, request, 'Fran');
    await pickExercise(page, BENCH);
    await logSetAt(page, 95, 5);
    await dismissPrCelebration(page);
    await endWorkout(page);
    await page.goto(`/r/${code}`);
    const steps = page.getByRole('region', { name: 'Steps' });
    await expect(steps).toContainText('4 sets · 6–8 reps');
    await expect(steps).not.toContainText('135');
    await page.getByRole('button', { name: 'Add it for later' }).click();
    // Their own copy's page: the link's has Start too.
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: /^Start/ }).first().click();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
  },

  async act(page) {
    // (Entering a mode can leave the exercise's page.)
    await picture(page, BENCH).click();
    await expect(page.getByText('6–8 reps', { exact: true })).toBeVisible();
    await expect(page.getByText('Set 1 of 4', { exact: true })).toBeVisible();
    await expect(weight(page)).toHaveValue('95');
    await expect(reps(page)).toHaveValue('5');
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await picture(page, PRESS).click();
    await expect(page.getByText('12–15 reps', { exact: true })).toBeVisible();
    await expect(weight(page)).toHaveValue('');
    await expect(reps(page)).toHaveValue('12');
  },

  async assert(page) {
    await picture(page, BENCH).click();
    await expect(page.getByText('Set 2 of 4', { exact: true })).toBeVisible();
    await expect(page.getByText('6–8 reps', { exact: true })).toBeVisible();
  },

  async afterReconnect(page) {
    await page.reload();
    await expect(page.getByText('Set 2 of 4', { exact: true })).toBeVisible();
  },
});
