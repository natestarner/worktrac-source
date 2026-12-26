import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { forEachConnectivityMode } from './support/parity';
import { addPerson } from './support/people';

// The end of the Log page's "Start a routine" row (Nate, 2026-12-26: four cards and then nothing
// looked like every routine there was). From six routines the row ends on "All N routines", which
// opens the Routines tab, and Back returns to the same place in the row.

const NAMES = ['Saturday Circuit', 'Deadlift Day', 'Squat and Bench', 'Upper Push', 'Leg Day', 'Pull and Grip', 'Core Finisher', 'Arms'];

async function seedRoutines(page: Page, request: APIRequestContext, person: string, names: string[]) {
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const { apiUrl } = await (await request.get('/config.json')).json();
  const headers = { Authorization: `Bearer ${token}` };
  const people = await (await request.get(`${apiUrl}/api/people`, { headers })).json();
  const { id } = people.find((p: { name: string }) => p.name === person);
  const catalog = await (await request.get(`${apiUrl}/api/exercises`, { headers })).json();
  // A new routine goes on top of the list, so the last one made is the first one shown.
  for (const name of [...names].reverse()) {
    const made = await request.post(`${apiUrl}/api/people/${id}/routines`, {
      headers,
      data: { name, exercises: [{ exerciseId: catalog[0].id }] },
    });
    expect(made.ok(), `made ${name}`).toBe(true);
  }
  await page.reload();
}

const restCard = (page: Page, count: number) => page.getByRole('button', { name: `All ${count} routines`, exact: true });

// Where the row is, from its own scroll position: a swipe is the browser's, so nothing on the page says.
const rowPosition = (page: Page) => page.locator('.picker-routines').evaluate((row) => Math.round(row.scrollLeft));

forEachConnectivityMode<void>('the routine row ends on a card for the rest, and Back returns to it, in every mode', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Runa');
    await seedRoutines(page, request, 'Runa', NAMES);
    await expect(restCard(page, 8)).toBeAttached();
  },

  async act(page) {
    const rest = restCard(page, 8);
    await expect(rest).toContainText('Leg Day');
    await expect(rest).toContainText('and 1 more');
    await rest.scrollIntoViewIfNeeded();
    await expect(rest).toBeInViewport({ ratio: 1 });
    await expect.poll(() => rowPosition(page)).toBeGreaterThan(0);
    await rest.click();
    await expect(page).toHaveURL(/\/app\/routines$/);
    await expect(page.getByRole('button', { name: 'Arms', exact: true })).toBeVisible();
    await page.goBack();
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    await expect(restCard(page, 8)).toBeInViewport({ ratio: 1 });
  },
});

test('the next person starts at the start of their own row', async ({ page, request }) => {
  await registerHousehold(page, request, 'Runa');
  await addPerson(page, 'Sam');
  await seedRoutines(page, request, 'Sam', [...NAMES].reverse());
  await seedRoutines(page, request, 'Runa', NAMES);
  await page.getByRole('button', { name: 'Runa', exact: true }).click();
  await restCard(page, 8).scrollIntoViewIfNeeded();
  await expect.poll(() => rowPosition(page)).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Sam', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Arms', exact: true })).toBeInViewport();
  expect(await rowPosition(page)).toBe(0);
});
