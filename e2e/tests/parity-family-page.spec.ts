import { expect, Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExerciseToRoutine, dismissPrCelebration, tapLogSet, startNewRoutine } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

const BENCH = 'Barbell Bench Press';

// The pill row's own buttons, by name (the reason is in parity-family-start.spec.ts's copy of this).
function personPill(page: Page, name: string) {
  return page.locator('.person-pill-scroll').getByRole('button', { name: new RegExp(`\\b${name}\\b`) });
}

// Every person's routines list the app fetches that already has `routine` on it, by person id (the reason is in
// parity-family-start.spec.ts's copy of this).
function watchRoutineLists(page: Page, routine: string) {
  const fetched = new Set<string>();
  page.on('response', async (response) => {
    const match = response.url().match(/\/api\/people\/(\d+)\/routines(\?|$)/);
    if (!match || response.request().method() !== 'GET' || !response.ok()) return;
    const body = await response.text().catch(() => '');
    if (body.includes(routine)) fetched.add(match[1]);
  });
  return fetched;
}

async function openFamily(page: Page) {
  // The menu, never an address: client-side routing works with no signal, a real navigation does not.
  await page.locator('.account-menu').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Family', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Family', exact: true })).toBeVisible();
}

// What the page says about a routine Nate and Sam started together today and logged a set each in. The same
// sentences before anything has synced (from the run the device named at the start) and after (from History's
// own group key): one body, called in every mode and again once the writes have landed.
async function expectTrainedTogether(page: Page) {
  const week = page.locator('.family-card').filter({ has: page.getByRole('heading', { name: 'This week', exact: true }) });
  await expect(week.getByText('Together once', { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(week.locator('.trends-figure')).toHaveText(/^2\s+workouts$/);
  // The board, as it is read out: each of them trained today with the other.
  await expect(week.getByText(/^Nate trained \w+day with Sam\.$/)).toBeAttached();
  await expect(week.getByText(/^Sam trained \w+day with Nate\.$/)).toBeAttached();

  // One row for the workout they shared, not one each.
  const today = page.getByRole('region', { name: 'Today', exact: true });
  await expect(today.getByText('Family Night', { exact: true })).toBeVisible();
  await expect(today.getByText(/^Nate and Sam together/)).toBeVisible();
  await expect(today.locator('.family-row--together')).toHaveCount(1);

  await expect(page.getByRole('heading', { name: 'Time together', exact: true })).toBeVisible();
  await expect(page.getByText('1 workout together', { exact: true })).toBeVisible();
}

// The Family page is worked out on the device from each person's History, with the sets still waiting to sync
// folded in, so it must read the same with no signal as online, including for a workout that has not reached
// the server at all. Making the routine Family needs a connection (routine CRUD is gated), so that is setup.
forEachConnectivityMode<Record<string, never>>('the Family page shows a workout done together, in every mode', {
  // Two people's sets, each starting History syncs: parity-family-start.spec.ts's reason and number.
  drainTimeout: 45000,
  setup: async (page, request) => {
    const ownerEmail = await registerHousehold(page, request, 'Nate');
    await page.getByRole('button', { name: '+ Add person' }).click();
    await page.getByPlaceholder('Name', { exact: true }).fill('Sam');
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    await expect(personPill(page, 'Sam')).toBeVisible();
    await setEarlyAccess(request, ownerEmail);
    await page.reload();
    await personPill(page, 'Nate').click();

    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Family Night');
    await addExerciseToRoutine(page, BENCH);
    await page.getByRole('switch', { name: 'Family' }).check();
    const fetched = watchRoutineLists(page, 'Family Night');
    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByText('Family Night', { exact: true })).toBeVisible();
    await expect.poll(() => fetched.size, { message: "both people's routines lists refetched after the save", timeout: 30_000 }).toBe(2);
    return {};
  },

  navigate: async (page) => {
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await expect(page.getByText('Family Night', { exact: true })).toBeVisible();
  },

  act: async (page) => {
    await page.getByRole('button', { name: /^Start / }).click();
    const ask = page.getByRole('dialog', { name: "Who's doing this?" });
    await ask.getByRole('checkbox', { name: 'Sam' }).check();
    await ask.getByRole('button', { name: 'Start for 2' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await tapLogSet(page);
    await dismissPrCelebration(page);
    await personPill(page, 'Sam').click();
    await tapLogSet(page);
    await dismissPrCelebration(page);
  },

  assert: async (page) => {
    await openFamily(page);
    await expectTrainedTogether(page);
  },

  // Both people's sets reached the server, and History itself now says they were started together.
  afterReconnect: async (page) => {
    await expectTrainedTogether(page);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Family', exact: true })).toBeVisible();
    await expectTrainedTogether(page);
  },
});
