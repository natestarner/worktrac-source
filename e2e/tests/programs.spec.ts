import { expect, test } from '@playwright/test';
import { addExercisesToRoutine, routineBuilder, showMyRoutines } from './support/exercises';
import { goHardOffline, goOnline } from './support/offline';
import { call, endToTheLog, finishRoutine, householdWithProgram, programOnLog } from './support/programs';
import { chooseFromRoutineMenu, openRoutineMenu, routineCard, routineMenuItem } from './support/routineCards';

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
  await builder.getByRole('button', { name: 'Add routines' }).click();
  await page.getByRole('button', { name: 'Leg Day', exact: true }).click();
  await page.getByRole('button', { name: 'Make a new routine' }).click();
  await routineBuilder(page).getByPlaceholder('Routine name (e.g. Push Day)').fill('Arm Day');
  await addExercisesToRoutine(page, ['Dumbbell Bicep Curl']);
  await routineBuilder(page).getByRole('button', { name: 'Save routine' }).click();
  await expect(builder.locator('.routine-step-name')).toHaveText(['Push Day', 'Leg Day', 'Arm Day']);
  // In a long note, what follows an empty line waits behind More on the program's page.
  const safety = `${'Three short workouts a week, with a day between. '.repeat(4)}If something hurts, stop and swap it.`;
  await builder.getByRole('button', { name: 'Add a note' }).click();
  await builder.getByRole('textbox', { name: 'Note' }).fill(`${safety}\n\nToo heavy: Do fewer and build up.`);
  // The grip's arrow keys, then Save: back on the program's page.
  await builder.getByRole('button', { name: /^Reorder: Arm Day/ }).press('ArrowUp');
  await builder.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.program-row-open')).toHaveText(['Push Day', 'Arm Day', 'Leg Day']);
  await expect(page.getByText(safety)).toBeVisible();
  await expect(page.getByText('Do fewer and build up.')).toHaveCount(0);
  await page.getByRole('button', { name: 'More: about this program' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Too heavy: Do fewer and build up.' })).toBeVisible();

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
  await showMyRoutines(page);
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
  await endToTheLog(page);
  await expect(programOnLog(page, 'Zorp Strong')).toContainText('1 of 2 done');
  await programOnLog(page, 'Zorp Strong').getByRole('button', { name: /done$/ }).click();
  await expect(page.locator('.program-row-open')).toHaveText(['Leg Day', 'Push Day']);
});

// Nate, 2026-12-28: a routine that is part of a program can't be deleted, and Huddle says so.
test("a routine in a program can't be deleted, from the list or its own page, until it is out of the program", async ({ page, request }) => {
  const { signed, personId } = await householdWithProgram(page, request, 'Nora', {
    name: 'Zorp Strong',
    routines: { 'Push Day': ['Barbell Bench Press'], 'Leg Day': ['Barbell Back Squat'] },
    weeks: [['Push Day'], ['Push Day']],
  });
  const sheet = page.getByRole('dialog', { name: 'Can\'t delete "Push Day"' });
  const words = "It's in this program. Take it out of the program first, then you can delete it.";

  // From the list: the program, in place of the question.
  await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
  await showMyRoutines(page);
  await chooseFromRoutineMenu(page, 'Push Day', 'Delete');
  await expect(sheet.getByText(words)).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  // From its own page, where the program is one tap away and Back returns to it.
  await routineCard(page, 'Push Day').getByRole('button', { name: 'Push Day', exact: true }).click();
  await chooseFromRoutineMenu(page, 'Push Day', 'Delete');
  await expect(sheet.getByText(words)).toBeVisible();
  await sheet.getByRole('button', { name: /^Zorp Strong/ }).click();
  await expect(page.getByRole('heading', { name: 'Zorp Strong' })).toBeVisible();
  await page.getByRole('button', { name: '← Routine', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Push Day' })).toBeVisible();

  // No signal: it can't be pressed, so nothing is left waiting to be sent.
  await goHardOffline(page);
  await expect(routineMenuItem(await openRoutineMenu(page, 'Push Day'), 'Delete')).toBeDisabled();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await goOnline(page);

  // Out of the program, by the swap on the program's page: now it can go.
  await chooseFromRoutineMenu(page, 'Push Day', 'Delete');
  await sheet.getByRole('button', { name: /^Zorp Strong/ }).click();
  await page.getByRole('button', { name: 'Push Day', exact: true }).first().click();
  await page.getByRole('button', { name: /^Swap for another routine/ }).click();
  await page.getByRole('dialog', { name: 'Swap Push Day' }).getByRole('button', { name: 'Leg Day', exact: true }).click();
  await page.getByRole('dialog', { name: 'Leg Day' }).getByRole('button', { name: /^Every time/ }).click();
  await expect(page.getByText('Leg Day is in Zorp Strong now')).toBeVisible();
  await page.getByRole('button', { name: '← Routine', exact: true }).click();
  await chooseFromRoutineMenu(page, 'Push Day', 'Delete');
  await page.getByRole('dialog', { name: 'Delete "Push Day"?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Routine deleted', { exact: true })).toBeVisible();
  await expect(routineCard(page, 'Push Day')).toHaveCount(0);

  // A Family routine in a program only Sam does: this list doesn't have it, and the server says whose it is.
  const sam = await call(request, signed, 'post', '/api/people', { name: 'Sam' });
  const [leg] = await call(request, signed, 'get', `/api/people/${personId}/routines`);
  await call(request, signed, 'put', `/api/people/${personId}/routines/${leg.id}`, {
    name: leg.name, family: true, exercises: leg.exercises.map((e: { exerciseId: number }) => ({ exerciseId: e.exerciseId })),
  });
  await call(request, signed, 'post', `/api/people/${sam.id}/programs`, { name: 'Zorp Sam', timesAround: 1, workouts: [{ week: 1, routineId: leg.id }] });
  const mine = (await call(request, signed, 'get', `/api/people/${personId}/programs`))[0];
  const other = await call(request, signed, 'post', `/api/people/${personId}/routines`, { name: 'Arm Day', exercises: [{ exerciseId: leg.exercises[0].exerciseId }] });
  await call(request, signed, 'put', `/api/people/${personId}/programs/${mine.id}`, { name: mine.name, timesAround: 1, workouts: [{ week: 1, routineId: other.id }] });
  await page.goto('/app/routines');
  await expect(routineCard(page, 'Arm Day')).toBeVisible();
  await chooseFromRoutineMenu(page, 'Leg Day', 'Delete');
  await page.getByRole('dialog', { name: 'Delete "Leg Day"?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Can\'t delete "Leg Day"' }).getByText('This routine is in Sam\'s program "Zorp Sam". Take it out of that program first.')).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(routineCard(page, 'Leg Day')).toBeVisible();
});

// Nate, 2026-12-30: "does the browser navigation work as you would expect?"
test('Back, Forward and a reload keep the week that was opened', async ({ page, request }) => {
  await householdWithProgram(page, request, 'Nora', {
    name: 'Zorp Strong',
    routines: { 'Push Day': ['Barbell Bench Press'], 'Leg Day': ['Barbell Back Squat'], 'Arm Day': ['Dumbbell Bicep Curl'] },
    weeks: [['Push Day'], ['Leg Day'], ['Arm Day']],
  });
  const onScreen = (workout: string) => expect(page.locator('.program-row-open')).toHaveText([workout]);
  await programOnLog(page, 'Zorp Strong').getByRole('button', { name: /done$/ }).click();
  await onScreen('Push Day');
  await page.getByRole('button', { name: /^Week 2/ }).click();
  await onScreen('Leg Day');
  await page.getByRole('button', { name: /^Week 3/ }).click();
  await onScreen('Arm Day');

  // Into a workout of that week and back, over a reload.
  await page.getByRole('button', { name: 'Arm Day', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^See/ }).click();
  await expect(page.getByRole('heading', { name: 'Arm Day' })).toBeVisible();
  await page.goBack();
  await onScreen('Arm Day');
  await page.reload();
  await onScreen('Arm Day');

  // One step back to the program however many weeks were looked at, the next one out of it.
  await page.goBack();
  await onScreen('Push Day');
  await page.goForward();
  await onScreen('Arm Day');
  await page.getByRole('button', { name: '← Week 1' }).click();
  await onScreen('Push Day');
  await page.goBack();
  await expect(programOnLog(page, 'Zorp Strong')).toBeVisible();
});

// Nate, 2026-12-30: Back closes what is open first ("Lets put it in now"). Here for a page's menu, a question over it,
// and a sheet whose button leaves the page. Every way a sheet can close: lib/sheetHistory.test.jsx.
test('Back closes an open sheet before it leaves the page', async ({ page, request }) => {
  await householdWithProgram(page, request, 'Nora', {
    name: 'Zorp Strong',
    routines: { 'Push Day': ['Barbell Bench Press'] },
    weeks: [['Push Day']],
  });
  await programOnLog(page, 'Zorp Strong').getByRole('button', { name: /done$/ }).click();
  await expect(page).toHaveURL(/\/app\/routines\/program\/\d+$/);
  const url = page.url();
  const menu = () => page.getByRole('button', { name: 'More: Zorp Strong' }).click();
  await menu();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(page.url()).toBe(url);

  await menu();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete program' }).click();
  await expect(page.getByRole('dialog', { name: 'Delete "Zorp Strong"?' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(page.url()).toBe(url);

  // Out of a sheet to another page, and back to this one with nothing open. The next Back leaves it.
  await page.getByRole('button', { name: 'Push Day', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^See/ }).click();
  await expect(page.getByRole('heading', { name: 'Push Day' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Zorp Strong' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goBack();
  await expect(programOnLog(page, 'Zorp Strong')).toBeVisible();
});
