import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { addPerson, switchToPerson } from './support/people';
import { call, householdWithProgram, programOnLog, Signed } from './support/programs';

// Saving a program while somebody else changes it, or twice, or with more than one thing to ask (Duet's retest of
// 2.6, 2027-01-01, R01 to R11). The other person is the API.

const PROGRAM = 'Zorp Plan';
const BENCH = 'Barbell Bench Press';
const DAYS = { 'Day A': [BENCH, 'Plank'], 'Day B': ['Barbell Back Squat'] };
const programs = (personId: number) => `/api/people/${personId}/programs`;
const builder = (page: Page) => page.getByRole('region', { name: 'Program builder' });
const save = (page: Page) => builder(page).getByRole('button', { name: 'Save', exact: true });

type Workout = { id: number; week: number; routineId: number };
async function saveElsewhere(request: APIRequestContext, signed: Signed, personId: number, change: (workouts: Workout[]) => object[]) {
  const [program] = await call(request, signed, 'get', programs(personId));
  const workouts = program.workouts.map(({ id, week, routineId }: Workout) => ({ id, week, routineId }));
  await call(request, signed, 'put', `${programs(personId)}/${program.id}`, { name: 'Theirs', timesAround: 1, workouts: change(workouts) });
}
const weekThree = (workouts: Workout[]) => [...workouts, { week: 3, routineId: workouts[1].routineId }];

test('a swap for every time keeps what somebody else changed since the page was opened', async ({ page, request }) => {
  const { signed, personId, programId } = await householdWithProgram(page, request, 'Nora', { name: PROGRAM, routines: DAYS, weeks: [['Day A'], ['Day B']] });
  await page.goto(`/app/routines/program/${programId}`);
  await page.getByRole('button', { name: 'Day A', exact: true }).click();
  await page.getByRole('button', { name: /^Swap for another routine/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Day B/ }).first().click();
  await saveElsewhere(request, signed, personId, weekThree);
  await page.getByRole('button', { name: /^Every time it comes up/ }).click();
  await expect(page.getByText('Day B is in Theirs now')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Theirs' })).toBeVisible();
  const [now] = await call(request, signed, 'get', programs(personId));
  expect(now.name).toBe('Theirs');
  expect(now.workouts.map((w: { week: number; name: string }) => [w.week, w.name])).toEqual([[1, 'Day B'], [2, 'Day B'], [3, 'Day B']]);
});

test('a save that failed once still asks before it replaces a change, and Cancel shows theirs', async ({ page, request }) => {
  const { signed, personId, programId } = await householdWithProgram(page, request, 'Nora', { name: PROGRAM, routines: DAYS, weeks: [['Day A'], ['Day B']] });
  await page.goto(`/app/routines/program/${programId}`);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await builder(page).getByRole('textbox', { name: 'Program name' }).fill('Mine');
  const url = `**${programs(personId)}/${programId}`;
  await page.route(url, (route) => (route.request().method() === 'PUT' ? route.abort() : route.fallback()));
  await save(page).click();
  await expect(page.getByText("Couldn't save that program.")).toBeVisible();
  await page.unroute(url);
  await saveElsewhere(request, signed, personId, weekThree);

  await save(page).click();
  const ask = page.getByRole('dialog', { name: 'Save yours anyway?' });
  await expect(ask).toContainText('Saving yours replaces those changes.');
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await builder(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Theirs' })).toBeVisible();
  await expect(page.getByText('0 of 3 done')).toBeVisible();

  // Saving mine over it is still there to choose.
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await save(page).click();
  await page.getByRole('dialog', { name: 'Save yours anyway?' }).getByRole('button', { name: 'Save mine' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mine' })).toBeVisible();
  expect((await call(request, signed, 'get', programs(personId)))[0].name).toBe('Mine');
});

test('with two things to ask, Save asks both and then saves', async ({ page, request }) => {
  const { signed, personId, programId } = await householdWithProgram(page, request, 'Nora', {
    name: PROGRAM, routines: { ...DAYS, 'Day C': ['Barbell Row'] }, weeks: [['Day A'], ['Day B'], ['Day A']],
  });
  await call(request, signed, 'post', `${programs(personId)}/${programId}/entries`, { key: crypto.randomUUID(), kind: 'GO_TO', lap: 1, week: 2 });
  await page.reload();
  await page.goto(`/app/routines/program/${programId}`);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await builder(page).getByRole('button', { name: /^Edit Week 1/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await builder(page).getByRole('button', { name: 'Add routines to week 1' }).click();
  await page.getByRole('region', { name: 'Your routines' }).getByRole('button', { name: /^Day C/ }).click();
  await page.getByRole('button', { name: 'Add 1' }).click();
  // Changed for the program alone, and left without Done.
  await builder(page).getByRole('button', { name: 'Details: Day C' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit this routine' }).click();
  await page.getByLabel('Routine name').fill('Day C v2');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();

  await save(page).click();
  await page.getByRole('dialog', { name: /^Save without your changes to/ }).getByRole('button', { name: 'Save program' }).click();
  await page.getByRole('dialog', { name: 'Save with the weeks moved?' }).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(builder(page)).toHaveCount(0);
  const [now] = await call(request, signed, 'get', programs(personId));
  expect(now.workouts.map((w: { week: number; name: string }) => [w.week, w.name])).toEqual([[1, 'Day B'], [1, 'Day C'], [2, 'Day A']]);
});

test('Save tapped twice makes one program', async ({ page, request }) => {
  const { signed, personId } = await householdWithProgram(page, request, 'Nora', { name: PROGRAM, routines: DAYS, weeks: [['Day A']], started: false });
  await page.route(`**${programs(personId)}`, async (route) => {
    if (route.request().method() === 'POST') await new Promise((done) => setTimeout(done, 800));
    await route.fallback();
  });
  await page.goto('/app/routines/program/new');
  await builder(page).getByRole('textbox', { name: 'Program name' }).fill('Twice');
  for (let n = 4; n > 1; n -= 1) await builder(page).getByRole('button', { name: 'Fewer weeks' }).click();
  await builder(page).getByRole('button', { name: 'Add routines to week 1' }).click();
  await page.getByRole('button', { name: /^Day A/ }).first().click();
  await page.getByRole('button', { name: 'Add 1' }).click();
  await builder(page).getByRole('button', { name: 'Save program' }).dblclick();
  await expect(page.getByRole('heading', { level: 1, name: 'Twice' })).toBeVisible();
  const now = await call(request, signed, 'get', programs(personId));
  expect(now.filter((p: { name: string }) => p.name === 'Twice')).toHaveLength(1);
});

test('editing a routine from inside the program is not taken for somebody else’s change', async ({ page, request }) => {
  const { signed, personId, programId } = await householdWithProgram(page, request, 'Nora', { name: PROGRAM, routines: DAYS, weeks: [['Day A'], ['Day B']] });
  await weekTarget(request, signed, personId, programId, 1);
  await page.goto('/app/log');
  await page.goto(`/app/routines/program/${programId}`);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await builder(page).getByRole('button', { name: 'Details: Day A' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit this routine' }).click();
  await page.getByRole('button', { name: new RegExp(`^(Details|Edit).*${BENCH}`) }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: /^Remove/ }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(builder(page)).toBeVisible();
  await builder(page).getByRole('textbox', { name: 'Program name' }).fill('Renamed');
  await save(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Renamed' })).toBeVisible();
});

async function weekTarget(request: APIRequestContext, signed: Signed, personId: number, programId: number, week: number) {
  const routine = (await call(request, signed, 'get', `/api/people/${personId}/routines?programs=true`)).find((r: { programId: number; name: string }) => r.programId === programId && r.name === 'Day A');
  const [program] = await call(request, signed, 'get', programs(personId));
  await call(request, signed, 'put', `${programs(personId)}/${programId}`, {
    name: PROGRAM, timesAround: 1,
    workouts: program.workouts.map(({ id, week: at, routineId }: Workout) => ({
      id, week: at, routineId, ...(at === week ? { targets: [{ stepId: routine.exercises[0].id, targetWeight: 75, targetReps: 6, targetUnit: 'lb' }] } : {}),
    })),
  });
}

test('a program’s workout is the same page from Log, and after a switch to somebody else and back', async ({ page, request }) => {
  const { signed, personId, programId } = await householdWithProgram(page, request, 'Nora', { name: PROGRAM, routines: DAYS, weeks: [['Day A'], ['Day B']] });
  await weekTarget(request, signed, personId, programId, 1);
  await page.reload();
  await addPerson(page, 'Sam');
  await switchToPerson(page, 'Nora');
  await page.getByRole('link', { name: 'Log' }).click();
  await programOnLog(page, PROGRAM).getByRole('button', { name: 'Day A', exact: true }).click();
  const there = async () => {
    await expect(page.getByText('Week 1, with its own targets.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Steps' })).toContainText('75 lb × 6');
  };
  await there();
  await switchToPerson(page, 'Sam');
  await expect(page.getByText('Week 1, with its own targets.')).toHaveCount(0);
  await switchToPerson(page, 'Nora');
  await there();
});

test('a program not started yet is still offered after a switch to somebody else and back', async ({ page, request }) => {
  const { programId } = await householdWithProgram(page, request, 'Nora', { name: PROGRAM, routines: DAYS, weeks: [['Day A'], ['Day B']], started: false });
  await addPerson(page, 'Sam');
  await switchToPerson(page, 'Nora');
  await page.goto(`/app/routines/program/${programId}`);
  await page.getByRole('button', { name: 'Day A', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start program' })).toBeVisible();
  await switchToPerson(page, 'Sam');
  await expect(page.getByRole('button', { name: 'Start program' })).toHaveCount(0);
  await switchToPerson(page, 'Nora');
  await expect(page.getByRole('heading', { level: 1, name: 'Day A' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start program' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start Day A' })).toHaveCount(0);
});
