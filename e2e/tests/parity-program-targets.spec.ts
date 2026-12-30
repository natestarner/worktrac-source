import { expect, Page } from '@playwright/test';
import { dismissPrCelebration, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { call, householdWithProgram, programOnLog } from './support/programs';

// A week with a name, a note and targets of its own for a routine another week does as it is. All of it is on the
// device before Start (the programs and routines lists), so the workout aims for that week's in every mode.

const NAME = 'Zorp Strong';
const BENCH = 'Barbell Bench Press';
const weight = (page: Page) => page.getByRole('textbox', { name: /^Weight \(/ });
const reps = (page: Page) => page.getByRole('textbox', { name: /^Reps/ });

forEachConnectivityMode<void>('a week with its own name and targets is what its workout aims for, in every mode', {
  async setup(page, request) {
    const { signed, personId, programId } = await householdWithProgram(page, request, 'Nora', {
      name: NAME,
      routines: { 'Push Day': [BENCH] },
      weeks: [['Push Day'], ['Push Day']],
    });
    const people = `/api/people/${personId}`;
    // The program's own Push Day, not the one on the Routines tab that it was made from.
    const routine = (await call(request, signed, 'get', `${people}/routines?programs=true`)).find((r: { programId: number | null }) => r.programId === programId);
    const [step] = routine.exercises;
    const target = (targetWeight: number, targetReps: number, targetRepsMax: number, targetSetCount: number) =>
      ({ targetWeight, targetReps, targetRepsMax, targetUnit: 'lb', targetSets: [], targetSetCount });
    await call(request, signed, 'put', `${people}/routines/${routine.id}`, {
      name: 'Push Day', exercises: [{ id: step.id, exerciseId: step.exerciseId, ...target(95, 10, 12, 4) }],
    });
    const program = (await call(request, signed, 'get', `${people}/programs`))[0];
    await call(request, signed, 'put', `${people}/programs/${programId}`, {
      name: NAME,
      timesAround: 1,
      workouts: program.workouts.map(({ id, week, routineId }: { id: number; week: number; routineId: number }) =>
        ({ id, week, routineId, ...(week === 1 ? { targets: [{ stepId: step.id, ...target(75, 6, 8, 2) }] } : {}) })),
      weeks: [{ week: 1, name: 'Easy week', note: 'Leave two in the tank.' }],
    });
    await page.reload();
    await expect(programOnLog(page, NAME)).toContainText('Easy week');
  },

  async act(page) {
    await page.getByRole('link', { name: 'Log' }).click();
    await programOnLog(page, NAME).getByRole('button', { name: 'Start Push Day' }).click();
    await expect(weight(page)).toHaveValue('75');
    await expect(reps(page)).toHaveValue('6');
    await tapLogSet(page);
    await dismissPrCelebration(page);
  },

  async assert(page) {
    await expect(page.getByText('75 lb × 6–8', { exact: true })).toBeVisible();
    await expect(page.getByText('Set 2 of 2', { exact: true })).toBeVisible();
  },

  async afterReconnect(page) {
    await page.reload();
    await expect(page.getByText('Set 2 of 2', { exact: true })).toBeVisible();
    // Its page says the week, and the other week is the routine as it is.
    await page.getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: NAME, exact: true }).click();
    await expect(page.getByText('Week 1 · Easy week')).toBeVisible();
    await expect(page.getByText('Leave two in the tank.')).toBeVisible();
    const see = async () => {
      await page.getByRole('button', { name: 'Push Day', exact: true }).click();
      await page.getByRole('button', { name: 'See the routine' }).click();
      return page.getByRole('region', { name: 'Steps' });
    };
    await expect(await see()).toContainText('2 sets · 75 lb × 6–8');
    await page.getByRole('button', { name: '← Program' }).click();
    await page.getByRole('button', { name: /^Week 2/ }).click();
    await expect(await see()).toContainText('4 sets · 95 lb × 10–12');
  },
});
