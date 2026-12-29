import { APIRequestContext, expect, Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './auth';
import { dismissPrCelebration, logSetAt } from './exercises';

// Programs through the API: what a spec is about starts once there is one.

export interface Signed {
  apiUrl: string;
  headers: Record<string, string>;
}

export async function signedIn(page: Page, request: APIRequestContext): Promise<Signed> {
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const { apiUrl } = await (await request.get('/config.json')).json();
  return { apiUrl, headers: { Authorization: `Bearer ${token}` } };
}

export async function call(request: APIRequestContext, { apiUrl, headers }: Signed, method: 'get' | 'post' | 'put', path: string, data?: unknown) {
  const response = await request[method](`${apiUrl}${path}`, { headers, data });
  expect(response.ok(), `${method} ${path}: ${response.status()} ${await response.text()}`).toBe(true);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export interface SeededProgram {
  signed: Signed;
  personId: number;
  programId: number;
}

// A household with programs on, self-paced routines (name to exercises), and a program over them: `weeks` holds
// routine names. Started, unless `started` is false.
export async function householdWithProgram(
  page: Page,
  request: APIRequestContext,
  person: string,
  { name, routines, weeks, timesAround = 1, started = true }:
    { name: string; routines: Record<string, string[]>; weeks: string[][]; timesAround?: number; started?: boolean },
): Promise<SeededProgram> {
  const email = await registerHousehold(page, request, person);
  await setEarlyAccess(request, email, 'programs');
  const signed = await signedIn(page, request);
  const personId = (await call(request, signed, 'get', '/api/people')).find((p: { name: string }) => p.name === person).id;
  const catalog: { id: number; name: string }[] = await call(request, signed, 'get', '/api/exercises');
  const made: Record<string, number> = {};
  for (const [routine, exercises] of Object.entries(routines)) {
    const ids = exercises.map((exercise) => ({ exerciseId: catalog.find((e) => e.name === exercise)!.id }));
    made[routine] = (await call(request, signed, 'post', `/api/people/${personId}/routines`, { name: routine, exercises: ids })).id;
  }
  const workouts = weeks.flatMap((week, i) => week.map((routine) => ({ week: i + 1, routineId: made[routine] })));
  const program = await call(request, signed, 'post', `/api/people/${personId}/programs`, { name, timesAround, workouts });
  if (started) await call(request, signed, 'post', `/api/people/${personId}/programs/${program.id}/start`, {});
  await page.reload();
  // On the device before a spec takes the network away.
  if (started) await expect(programOnLog(page, name)).toBeVisible();
  return { signed, personId, programId: program.id };
}

// The Log page's card for the program being done.
export const programOnLog = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

// One set of the routine on screen (its only exercise), then Finish: the sheet that ends the workout.
export async function finishRoutine(page: Page, weight = 45) {
  await logSetAt(page, weight, 8);
  await dismissPrCelebration(page);
  await page.getByRole('region', { name: /^Routine: / }).getByRole('button', { name: 'Finish routine' }).click();
  return page.getByRole('dialog', { name: 'End this workout?' });
}

// Ends it, the first time: a household of one is asked once who is in it.
export async function endFirstWorkout(page: Page) {
  await page.getByRole('dialog', { name: 'End this workout?' }).getByRole('button', { name: 'End workout' }).click();
  await page.getByRole('button', { name: 'Just me' }).click();
}
