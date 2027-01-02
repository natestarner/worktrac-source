import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from '../tests/support/auth';
import { routineBuilder } from '../tests/support/exercises';
import { addPerson } from '../tests/support/people';
import { chooseFromRoutineMenu, routineCard } from '../tests/support/routineCards';

// What 2.6 added to a routine: rep ranges, the plan's own sets and reps, and programs whose weeks have targets for
// the routine's steps. An older app shows none of it whole, opens the routine and saves it, and all of it is still
// there. household-on-two-versions.spec.ts says how these run.

const NAME = 'Zorp Two Versions';

async function signedInApi(page: Page, request: APIRequestContext) {
  const { apiUrl } = await (await request.get('/config.json')).json();
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  return async (method: 'get' | 'post' | 'put', path: string, data?: unknown): Promise<any> => {
    const response = await request[method](`${apiUrl}/api${path}`, { headers: { Authorization: `Bearer ${token}` }, data });
    expect(response.ok(), `${method} ${path}: ${response.status()} ${await response.text()}`).toBe(true);
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  };
}

type Call = Awaited<ReturnType<typeof signedInApi>>;

async function stepsOf(call: Call) {
  const library: any[] = await call('get', '/exercises');
  return (name: string, more: object) => {
    const found = library.find((exercise) => exercise.name === name);
    expect(found, `${name} is in the library`).toBeTruthy();
    return { exerciseId: found.id, targetSets: [], targetSetCount: 0, ...more };
  };
}

const target = (targetWeight: number | null, targetReps: number, targetRepsMax: number) =>
  ({ targetWeight, targetReps, targetRepsMax, targetUnit: targetWeight === null ? null : 'lb' });

const targetsOf = (routine: any) => routine.exercises.map((step: any) => ({
  exercise: step.exerciseName,
  weight: step.targetWeight,
  reps: step.targetReps,
  repsMax: step.targetRepsMax,
  sets: step.targetSets,
  count: step.targetSetCount,
  plan: step.plan,
}));

// From 2.6 on, Routines opens on Programs while a program is under way, and the routines are a tap away. The switch
// comes with the list of programs, so it is waited for; an app from before it has none.
async function toTheRoutines(page: Page) {
  const routines = page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Routines', exact: true });
  const hasSwitch = await routines.waitFor({ timeout: 5_000 }).then(() => true, () => false);
  if (hasSwitch) await routines.click();
}

async function renameInTheOlderApp(page: Page) {
  await page.goto('/app/routines');
  await toTheRoutines(page);
  await expect(routineCard(page, NAME)).toBeVisible();
  await chooseFromRoutineMenu(page, NAME, 'Edit');
  await routineBuilder(page).getByPlaceholder('Routine name (e.g. Push Day)').fill(`${NAME} renamed`);
  await routineBuilder(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);
  await toTheRoutines(page);
  await expect(routineCard(page, `${NAME} renamed`)).toBeVisible();
}

async function planned(call: Call) {
  const step = await stepsOf(call);
  const everySet = [target(95, 10, 12), target(105, 8, 10), target(115, 6, 8)];
  return [
    step('Barbell Bench Press', { ...target(135, 6, 8), targetSetCount: 4 }),
    step('Dumbbell Overhead Press', { ...everySet[0], targetSets: everySet, targetSetCount: 3 }),
    step('Push-up', { ...target(null, 12, 15), targetSetCount: 2 }),
  ];
}

test('an older app saves a routine with rep ranges, used in a program, and nothing in either is lost @older-app', async ({ page, request }) => {
  await registerHousehold(page, request, 'Odile');
  const call = await signedInApi(page, request);
  const [person] = await call('get', '/people');
  const people = `/people/${person.id}`;
  const made = await call('post', `${people}/routines`, { name: NAME, family: false, exercises: await planned(call) });
  const program = await call('post', `${people}/programs`, {
    name: 'Zorp Eight Weeks', timesAround: 1,
    workouts: [
      { week: 1, routineId: made.id, targets: [{ stepId: made.exercises[0].id, ...target(95, 10, 12), targetSets: [], targetSetCount: 2 }] },
      { week: 2, routineId: made.id },
    ],
    weeks: [{ week: 1, name: 'Easy week', note: 'Leave two in the tank.' }],
  });
  await call('post', `${people}/programs/${program.id}/start`, {});
  const routine = async () => (await call('get', `${people}/routines`)).find((r: any) => r.id === made.id);
  const programNow = async () => (await call('get', `${people}/programs`)).find((p: any) => p.id === program.id);
  const before = targetsOf(await routine());
  const programBefore = await programNow();
  expect(before[0].repsMax, 'the server really keeps a range').toBe(8);
  expect(programBefore.workouts[0].targets, 'the week really has its own targets').toHaveLength(1);

  await renameInTheOlderApp(page);

  expect(targetsOf(await routine())).toEqual(before);
  // The program has its own copy of the routine (Nate, 2026-12-30), so neither the new name nor deleting the one on the
  // list reaches it.
  const programStays = async () => {
    const { workouts, weeks } = await programNow();
    expect(workouts).toEqual(programBefore.workouts);
    expect(weeks).toEqual(programBefore.weeks);
  };
  await programStays();
  await chooseFromRoutineMenu(page, `${NAME} renamed`, 'Delete');
  await page.getByRole('dialog').getByRole('button', { name: /^Delete/ }).click();
  await expect(routineCard(page, `${NAME} renamed`)).toHaveCount(0);
  await expect.poll(routine, 'it is gone from the list').toBeUndefined();
  await programStays();
});

test("an older app opens every page on a workout from a program @older-app", async ({ page, request }) => {
  await registerHousehold(page, request, 'Odile');
  const call = await signedInApi(page, request);
  const [person] = await call('get', '/people');
  const people = `/people/${person.id}`;
  const made = await call('post', `${people}/routines`, { name: NAME, family: false, exercises: await planned(call) });
  const program = await call('post', `${people}/programs`, {
    name: 'Zorp Eight Weeks', timesAround: 1, workouts: [{ week: 1, routineId: made.id }, { week: 2, routineId: made.id }],
  });
  await call('post', `${people}/programs/${program.id}/start`, {});
  const now = Date.now();
  await call('post', `${people}/live-sets`, {
    exerciseId: made.exercises[0].exerciseId, weight: 135, reps: 7, idempotencyKey: `newer-things-${now}`,
    clientLoggedAt: new Date(now - 60_000).toISOString(),
    routineRun: {
      key: `newer-things-run-${now}`, routineId: made.id, routineName: NAME, startedAt: new Date(now - 120_000).toISOString(),
      stepId: made.exercises[0].id, programWorkoutId: program.workouts[0].id, programWeek: 1,
    },
  });
  const [session] = await call('get', `${people}/history`);
  expect(JSON.stringify(session), 'the workout really came from the program').toContain('Zorp Eight Weeks');

  for (const [path, heading] of [['log', 'Log'], ['history', 'History'], ['prs', 'Personal records'], ['routines', 'Routines'], ['trends', 'Trends']]) {
    await page.goto(`/app/${path}`);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText(/something went wrong/i)).toHaveCount(0);
  }
  await page.goto('/app/history');
  await expect(page.getByText('Barbell Bench Press').first()).toBeVisible();
});

test("an older app saves a family routine from somebody else's list, and its plan stays @older-app", async ({ page, request }) => {
  const email = await registerHousehold(page, request, 'Odile');
  await setEarlyAccess(request, email, 'family_routines');
  await addPerson(page, 'Bram');
  const call = await signedInApi(page, request);
  const all: any[] = await call('get', '/people');
  const [odile, bram] = ['Odile', 'Bram'].map((name) => all.find((p) => p.name === name));
  const made = await call('post', `/people/${odile.id}/routines`, { name: NAME, family: true, exercises: await planned(call) });
  const seenBy = async (person: any) => (await call('get', `/people/${person.id}/routines`)).find((r: any) => r.id === made.id);
  const before = { odile: targetsOf(await seenBy(odile)), bram: targetsOf(await seenBy(bram)) };
  expect(before.bram[1].plan, 'Bram is shown the plan').not.toBeNull();

  // Bram has no targets of their own, so what the older app shows them is the plan's first set.
  await page.reload();
  await page.getByRole('button', { name: 'Bram', exact: true }).click();
  await renameInTheOlderApp(page);
  expect({ odile: targetsOf(await seenBy(odile)), bram: targetsOf(await seenBy(bram)) }).toEqual(before);
});
