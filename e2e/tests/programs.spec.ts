import { expect, test } from '@playwright/test';
import { addExercisesToRoutine, routineBuilder } from './support/exercises';
import { endFirstWorkout, finishRoutine, householdWithProgram, programOnLog } from './support/programs';

// Changing a program somebody is doing: all of it needs a connection, or starts from something that does.

test('a program is edited with a routine made on the way, swapped, and deleted', async ({ page, request }) => {
  await householdWithProgram(page, request, 'Nora', {
    name: 'Zorp Strong',
    routines: { 'Push Day': ['Barbell Bench Press'], 'Leg Day': ['Barbell Back Squat'] },
    weeks: [['Push Day']],
  });
  await programOnLog(page, 'Zorp Strong').getByRole('button', { name: /done$/ }).click();
  const menu = async (choice: string) => {
    await page.getByRole('button', { name: 'More: Zorp Strong' }).click();
    await page.getByRole('dialog').getByRole('button', { name: choice }).click();
  };

  // A new routine from the add screen joins the week, with what was ticked before it.
  await menu('Edit program');
  const builder = page.getByRole('region', { name: 'Program builder' });
  await builder.getByRole('button', { name: 'Add workouts' }).click();
  await page.getByRole('button', { name: 'Leg Day', exact: true }).click();
  await page.getByRole('button', { name: 'Make a new routine' }).click();
  await routineBuilder(page).getByPlaceholder('Routine name (e.g. Push Day)').fill('Arm Day');
  await addExercisesToRoutine(page, ['Dumbbell Bicep Curl']);
  await routineBuilder(page).getByRole('button', { name: 'Save routine' }).click();
  await expect(builder.locator('.routine-step-name')).toHaveText(['Push Day', 'Leg Day', 'Arm Day']);
  // The grip's arrow keys, then Save: back on the program's page.
  await builder.getByRole('button', { name: /^Reorder: Arm Day/ }).press('ArrowUp');
  await builder.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.program-row-open')).toHaveText(['Push Day', 'Arm Day', 'Leg Day']);

  // Every time: the program changes.
  const swap = async (workout: string, routine: string, how: RegExp) => {
    await page.getByRole('button', { name: workout, exact: true }).click();
    await page.getByRole('button', { name: /^Swap for another routine/ }).click();
    await page.getByRole('dialog', { name: `Swap ${workout}` }).getByRole('button', { name: routine, exact: true }).click();
    await page.getByRole('dialog', { name: routine }).getByRole('button', { name: how }).click();
  };
  await swap('Arm Day', 'Leg Day', /^Every time/);
  await expect(page.locator('.program-row-open')).toHaveText(['Push Day', 'Leg Day', 'Leg Day']);

  // Deleted: the routines and the list stay.
  await menu('Delete program');
  await page.getByRole('dialog', { name: 'Delete "Zorp Strong"?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);
  await expect(page.getByRole('region', { name: 'Programs' })).toHaveCount(0);
  await expect(page.getByText('Arm Day', { exact: true })).toBeVisible();
});

test('a workout swapped just this time counts in its place', async ({ page, request }) => {
  await householdWithProgram(page, request, 'Nora', {
    name: 'Zorp Strong',
    routines: { 'Push Day': ['Barbell Bench Press'], 'Leg Day': ['Barbell Back Squat'] },
    weeks: [['Push Day', 'Push Day']],
  });
  await programOnLog(page, 'Zorp Strong').getByRole('button', { name: /done$/ }).click();
  await page.getByRole('button', { name: 'Push Day', exact: true }).first().click();
  await page.getByRole('button', { name: /^Swap for another routine/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leg Day', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Just this time/ }).click();
  await finishRoutine(page);
  await endFirstWorkout(page);
  await expect(programOnLog(page, 'Zorp Strong')).toContainText('1 of 2 done');
  await programOnLog(page, 'Zorp Strong').getByRole('button', { name: /done$/ }).click();
  await expect(page.locator('.program-row-open')).toHaveText(['Leg Day', 'Push Day']);
});
