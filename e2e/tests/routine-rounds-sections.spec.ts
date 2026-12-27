import { expect, test } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { chooseFromRoutineMenu } from './support/routineCards';

// The foot of the Workout's box, whose spaces inside a phrase don't break.
const UNTIL_READY = /^Timing and repeats.*until\sready\sbetween\srounds/;

// Rounds and sections (the builder hand-off, Dec 2026): a warm-up and a cool-down that play once,
// a Workout that repeats, the rest between rounds, and the total that counts them -- built, saved,
// and read back from the server.
test.describe('Routine rounds and sections', () => {
  test('build a warm-up, a repeating workout and a cool-down, and read them back', async ({ page, request }) => {
    const email = await registerHousehold(page, request, 'Rowan');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill('Circuit');
    await builder.getByRole('switch', { name: 'Timed' }).check();

    // A plain routine is one box under "Exercises"; a warm-up step brings the sections.
    await addExercisesToRoutine(page, ['Plank', 'Run']);
    await expect(builder.getByRole('group', { name: 'Warm-up' })).toHaveCount(0);
    await addExercisesToRoutine(page, ['Jumping Jack'], 'Warm-up');
    await addExercisesToRoutine(page, ["Child's Pose"], 'Cool-down');
    await expect(builder.getByRole('group', { name: 'Warm-up' })).toBeVisible();
    await expect(builder.getByRole('group', { name: 'Cool-down' })).toBeVisible();

    // Three rounds: the Workout box says it repeats, and its foot opens every time in it, the rest between rounds too.
    await builder.getByRole('button', { name: 'More rounds' }).click();
    await builder.getByRole('button', { name: 'More rounds' }).click();
    const workout = builder.getByRole('group', { name: 'Workout' });
    await expect(workout.getByText('Repeats 3 times')).toBeVisible();
    await workout.getByRole('button', { name: /^Timing and repeats/ }).click();
    const box = page.getByRole('dialog', { name: 'Workout' });
    await box.getByRole('button', { name: /^Rest between rounds/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Rest between rounds' });
    await sheet.getByRole('checkbox', { name: 'Until ready' }).check();
    await sheet.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(box.getByRole('button', { name: 'Rest between rounds Until ready' })).toBeVisible();
    await box.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(workout.getByRole('button', { name: UNTIL_READY })).toBeVisible();
    await expect(builder.getByText(/rests until ready/)).toBeVisible();

    await builder.getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
    await expect(page.getByText('Circuit', { exact: true })).toBeVisible();

    // Read back from the server: the sections, the rounds and the rest come back as saved.
    await page.reload();
    await chooseFromRoutineMenu(page, 'Circuit', 'Edit');
    await expect(builder.getByRole('group', { name: 'Warm-up' }).getByRole('button', { name: /^Reorder: Jumping Jack/ })).toBeVisible();
    await expect(builder.getByRole('group', { name: 'Cool-down' }).getByRole('button', { name: /^Reorder: Child's Pose/ })).toBeVisible();
    await expect(workout.getByText('Repeats 3 times')).toBeVisible();
    await expect(workout.getByRole('button', { name: UNTIL_READY })).toBeVisible();

    // Remove from the step's sheet, and Undo puts it back.
    await builder.getByRole('button', { name: /^Details: Plank/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Remove: Plank/ }).click();
    await expect(builder.getByRole('button', { name: /^Reorder: Plank/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(workout.getByRole('button', { name: /^Reorder: Plank/ })).toBeVisible();
  });
});
