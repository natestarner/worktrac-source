import { expect, test, type Locator } from '@playwright/test';
import { addExercisesToRoutine, routineBuilder, showMyPrograms, showMyRoutines } from './support/exercises';
import { expectEditingPastWorkout, pastWorkout } from './support/history';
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

// Nate, 2026-12-30: a program always has its own copy of every routine, so the one on the Routines tab can be changed or
// deleted without it.
test("a program keeps its own copy of a routine, whatever happens to the one on the Routines tab", async ({ page, request }) => {
  const { signed, personId } = await householdWithProgram(page, request, 'Nora', {
    name: 'Zorp Strong',
    routines: { 'Push Day': ['Barbell Bench Press'], 'Leg Day': ['Barbell Back Squat'] },
    weeks: [['Push Day'], ['Push Day']],
  });
  await call(request, signed, 'post', '/api/people', { name: 'Sam' });
  const program = page.getByRole('heading', { name: 'Zorp Strong' });
  const openProgram = async () => {
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await showMyPrograms(page);
    await page.getByRole('button', { name: 'Zorp Strong', exact: true }).click();
    await expect(program).toBeVisible();
  };
  const seeOwn = async (name: string) => {
    await page.getByRole('button', { name, exact: true }).first().click();
    await page.getByRole('button', { name: 'See the routine' }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
  };

  // Changed inside the program: every week of it, and nothing on the Routines tab.
  await openProgram();
  await seeOwn('Push Day');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const builder = page.getByRole('region', { name: 'Routine builder' });
  await expect(builder).toContainText('Changes every week of Zorp Strong. Push Day on your Routines tab stays as it is.');
  await builder.getByRole('textbox', { name: 'Routine name' }).fill('Push Heavy');
  await builder.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Push Heavy' })).toBeVisible();

  // The program's own is taken out in the program, never deleted from under it.
  const menu = await openRoutineMenu(page, 'Push Heavy');
  await expect(routineMenuItem(menu, 'Copy to')).toBeVisible();
  await expect(routineMenuItem(menu, 'Delete')).toHaveCount(0);
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  // The one on the list can. No signal: it can't be pressed, so nothing is left waiting to be sent.
  await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
  await showMyRoutines(page);
  await expect(page.getByText('Push Heavy')).toHaveCount(0);
  await goHardOffline(page);
  await expect(routineMenuItem(await openRoutineMenu(page, 'Push Day'), 'Delete')).toBeDisabled();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await goOnline(page);
  await chooseFromRoutineMenu(page, 'Push Day', 'Delete');
  await page.getByRole('dialog', { name: 'Delete "Push Day"?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Routine deleted', { exact: true })).toBeVisible();
  await expect(routineCard(page, 'Push Day')).toHaveCount(0);
  await openProgram();
  await expect(page.getByRole('button', { name: 'Push Heavy', exact: true })).toHaveCount(1);

  // Done with the family, it puts nothing on anybody's list, and deleting it takes nothing off one.
  const people = await call(request, signed, 'get', '/api/people');
  const [mine] = await call(request, signed, 'get', `/api/people/${personId}/programs`);
  await call(request, signed, 'post', `/api/people/${personId}/programs/${mine.id}/start`, { personIds: people.map((p: { id: number }) => p.id) });
  const sam = people.find((p: { name: string }) => p.name === 'Sam');
  expect(await call(request, signed, 'get', `/api/people/${sam.id}/routines`)).toEqual([]);
  await page.getByRole('button', { name: 'More: Zorp Strong' }).click();
  await page.getByRole('button', { name: /^Delete program/ }).click();
  await page.getByRole('dialog', { name: 'Delete "Zorp Strong"?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(program).toHaveCount(0);
  await showMyRoutines(page);
  await expect(routineCard(page, 'Leg Day')).toBeVisible();
  await expect(page.getByText('Push Heavy')).toHaveCount(0);
});

// Nate, 2026-12-30: "does the browser navigation work as you would expect?"
// Nate, 2026-12-31: "If you build a standalone routine, why would it ever be hidden?"
test("a routine changed in a program and the person's own both go in it", async ({ page, request }) => {
  const { signed, personId, programId } = await householdWithProgram(page, request, 'Nora', {
    name: 'Zorp Strong',
    routines: { 'Push Day': ['Barbell Bench Press'], 'Leg Day': ['Barbell Back Squat'] },
    weeks: [['Push Day'], ['Leg Day']],
  });
  await programOnLog(page, 'Zorp Strong').getByRole('button', { name: /done$/ }).click();
  await page.getByRole('button', { name: 'More: Zorp Strong' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit program' }).click();
  const program = page.getByRole('region', { name: 'Program builder' });
  const change = async (row: Locator, exercise: string) => {
    await row.click();
    await page.getByRole('button', { name: 'Edit this routine' }).click();
    await addExercisesToRoutine(page, [exercise]);
    await routineBuilder(page).getByRole('button', { name: /^(Save|Done)$/ }).click();
    await expect(program).toBeVisible();
  };
  const rows = program.getByRole('button', { name: /^Details: Push Day/ });
  await change(rows.first(), 'Dumbbell Bicep Curl');

  await program.getByRole('button', { name: 'Open week 2' }).click();
  await program.getByRole('button', { name: 'Add routines to week 2' }).click();
  await expect(page.getByRole('region', { name: 'Your routines' }).getByRole('button')).toHaveCount(2);
  await page.getByRole('button', { name: 'Push Day', exact: true }).click();
  const which = page.getByRole('dialog', { name: 'Which Push Day?' });
  await expect(which.getByText('Push Day was edited in this program, which doesn’t change your own. So there are two now.')).toBeVisible();
  await expect(which.getByRole('button', { name: /^The one in week 1/ })).toContainText('2 exercises, with Dumbbell Bicep Curl');
  await which.getByRole('button', { name: /^The one on your Routines tab/ }).click();
  await page.getByRole('button', { name: 'Add 1', exact: true }).click();
  await change(rows.nth(1), 'Barbell Back Squat');
  await page.reload();
  await program.getByRole('button', { name: 'Open week 2' }).click();
  await expect(program.locator('.routine-step-name')).toHaveText(['Push Day', 'Leg Day', 'Push Day']);
  await program.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(program).toHaveCount(0);

  // Each week has its own, and the one on the Routines tab is as it was.
  const routines: { id: number; programId: number | null; exercises: { exerciseName: string }[] }[] = await call(request, signed, 'get', `/api/people/${personId}/routines?programs=true`);
  const holds = (id?: number) => routines.find((r) => r.id === id)!.exercises.map((e) => e.exerciseName);
  const { workouts } = (await call(request, signed, 'get', `/api/people/${personId}/programs`)).find((p: { id: number }) => p.id === programId);
  expect(workouts.map((w: { routineId: number }) => holds(w.routineId))).toEqual([
    ['Barbell Bench Press', 'Dumbbell Bicep Curl'],
    ['Barbell Back Squat'],
    ['Barbell Bench Press', 'Barbell Back Squat'],
  ]);
  expect(holds(routines.find((r) => r.programId == null && r.exercises[0].exerciseName === 'Barbell Bench Press')?.id)).toEqual(['Barbell Bench Press']);
});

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

// test-2.6, PRG-F5: it ended on all of History, with no way back to the program.
test('after fixing a finished workout, one tap leads back to the program, whose own Back still works', async ({ page, request }) => {
  await householdWithProgram(page, request, 'Nora', {
    name: 'Zorp Strong',
    routines: { 'Push Day': ['Barbell Bench Press'], 'Leg Day': ['Barbell Back Squat'] },
    weeks: [['Push Day', 'Leg Day']],
  });
  await programOnLog(page, 'Zorp Strong').getByRole('button', { name: 'Start' }).click();
  await finishRoutine(page);
  await endToTheLog(page);

  await programOnLog(page, 'Zorp Strong').getByRole('button', { name: /done$/ }).click();
  await page.getByRole('button', { name: /^Push Day/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Open in History' }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expectEditingPastWorkout(page);
  await pastWorkout(page).getByRole('button', { name: 'Done', exact: true }).click();

  // That day alone, as it was opened.
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: '← Back to Zorp Strong' }).click();
  await expect(page.getByRole('heading', { name: 'Zorp Strong' })).toBeVisible();
  await page.getByRole('button', { name: '← Programs' }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);
});
