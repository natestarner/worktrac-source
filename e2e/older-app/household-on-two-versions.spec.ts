import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from '../tests/support/auth';
import { pickExercise, routineBuilder, tapLogSet } from '../tests/support/exercises';
import { chooseFromRoutineMenu, routineCard } from '../tests/support/routineCards';

// One household on two versions of the app: somebody has today's, somebody else still has an older App Store
// one. Today's app writes what only it knows about, straight to the server. The older app then opens it, uses
// it and saves it, and none of it may be lost.
//
// This runs INSIDE the older version's checkout (scripts/older-app.sh copies it there), so the page and
// ../tests/support are the older app's own. Keep to what every version in versions.txt has.

type Api = {
  get: (path: string) => Promise<any>;
  send: (method: 'post' | 'put', path: string, data: unknown) => Promise<any>;
};

async function signedInApi(page: Page, request: APIRequestContext): Promise<Api> {
  const { apiUrl } = await (await request.get('/config.json')).json();
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const headers = { Authorization: `Bearer ${token}` };
  const read = async (response: any, what: string) => {
    expect(response.ok(), `${what}: ${response.status()} ${await response.text()}`).toBe(true);
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  };
  return {
    get: async (path) => read(await request.get(`${apiUrl}/api${path}`, { headers }), path),
    send: async (method, path, data) => read(await request[method](`${apiUrl}/api${path}`, { headers, data }), path),
  };
}

const NAME = 'Zorp Two Versions';

// What today's app knows about a routine and an older one may not. An older app's save leaves all of it alone.
const newerParts = (routine: any) => ({
  tags: routine.tags,
  circuits: routine.circuits,
  steps: routine.exercises.map((step: any) => ({
    exercise: step.exerciseName,
    section: step.section,
    circuit: step.circuitId,
    alternatives: step.alternatives,
    chosen: step.chosen,
    alternativeTargets: step.alternativeTargets,
    targetSets: step.targetSets,
    note: step.note,
  })),
});

async function householdWithTodaysRoutine(page: Page, request: APIRequestContext) {
  const email = await registerHousehold(page, request, 'Odile');
  await setEarlyAccess(request, email, 'timed_routines');
  const api = await signedInApi(page, request);
  const [person] = await api.get('/people');
  const library: any[] = await api.get('/exercises');
  const id = (name: string) => {
    const found = library.find((exercise) => exercise.name === name);
    expect(found, `${name} is in the library`).toBeTruthy();
    return found.id;
  };

  const circuit = (name: string | null, rounds: number) => ({
    id: null, name, rounds, oneAtATime: false, roundRestSeconds: 45, roundRestUntilReady: false,
    restAfterSeconds: 60, restAfterUntilReady: false,
  });
  const step = (name: string, more: object) => ({
    exerciseId: id(name), stepMode: 'countdown', durationSeconds: 30, restAfterSeconds: 10, note: `Note on ${name}`,
    section: 'main', targetSets: [], targetSetCount: 0, alternatives: [], alternativeTargets: [], ...more,
  });
  const rounds = [
    { targetWeight: 20, targetReps: 12, targetUnit: 'lb' },
    { targetWeight: 25, targetReps: 10, targetUnit: 'lb' },
    { targetWeight: 30, targetReps: 8, targetUnit: 'lb' },
  ];
  await api.send('post', `/people/${person.id}/routines`, {
    name: NAME, family: false, routineType: 'timed', rounds: 1, tags: ['Garage'], suggestedTagOff: true,
    circuits: [circuit('Strength', 3), circuit(null, 2)],
    exercises: [
      step('Dumbbell Goblet Squat', { circuit: 0, ...rounds[0], targetSets: rounds }),
      step('Push-up', {
        circuit: 0,
        alternatives: [{ exerciseId: id('Plank'), note: 'If your wrist hurts' }],
        chosenExerciseId: id('Plank'),
      }),
      step('Burpee', { circuit: 1 }),
      step('Air Squat', { circuit: 1 }),
    ],
  });
  const routine = async () => (await api.get(`/people/${person.id}/routines`)).find((r: any) => r.name.startsWith(NAME));
  return { api, person, id, routine };
}

test("an older app opens and saves a routine made in today's app, and nothing in it is lost @older-app", async ({ page, request }) => {
  const { routine } = await householdWithTodaysRoutine(page, request);
  const before = await routine();
  expect(before.circuits, 'the routine really holds two circuits').toHaveLength(2);
  expect(before.tags).toEqual(['Garage']);

  await page.goto('/app/routines');
  await expect(routineCard(page, NAME)).toBeVisible();
  await chooseFromRoutineMenu(page, NAME, 'Edit');
  await routineBuilder(page).getByPlaceholder('Routine name (e.g. Push Day)').fill(`${NAME} renamed`);
  await routineBuilder(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);
  await expect(routineCard(page, `${NAME} renamed`)).toBeVisible();

  const after = await routine();
  expect(after.name).toBe(`${NAME} renamed`);
  expect(newerParts(after)).toEqual(newerParts(before));
});

test("an older app shows and logs beside sets made in today's app @older-app", async ({ page, request }) => {
  const { api, person, id } = await householdWithTodaysRoutine(page, request);
  const now = Date.now();
  // Three sets from today's app, which also sends the workout's time zone.
  for (const [i, weight] of [45, 95, 135].entries()) {
    await api.send('post', `/people/${person.id}/live-sets`, {
      exerciseId: id('Barbell Bench Press'), weight, reps: 8, idempotencyKey: `two-versions-${now}-${i}`,
      clientLoggedAt: new Date(now - (3 - i) * 60_000).toISOString(), timeZone: 'America/Los_Angeles',
    });
  }

  await page.reload();
  await pickExercise(page, 'Barbell Bench Press');
  await tapLogSet(page);
  await expect
    .poll(async () => {
      const [session] = await api.get(`/people/${person.id}/history`);
      return session?.entries.flatMap((entry: any) => entry.sets).length;
    }, { message: 'the older app\'s set joins the same workout' })
    .toBe(4);

  // Every page opens on data the newer app wrote. An app that can't read an answer shows its error page.
  for (const [path, heading] of [['log', 'Log'], ['history', 'History'], ['prs', 'Personal records'], ['routines', 'Routines'], ['trends', 'Trends']]) {
    await page.goto(`/app/${path}`);
    await expect(page.locator('main#main-content')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText(/something went wrong/i)).toHaveCount(0);
  }
  await page.goto('/app/history');
  await expect(page.getByText('Barbell Bench Press').first()).toBeVisible();
});
