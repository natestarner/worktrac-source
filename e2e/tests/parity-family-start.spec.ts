import { expect, Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExerciseToRoutine, dismissPrCelebration, tapLogSet, startNewRoutine } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { chooseFromRoutineMenu } from './support/routineCards';

const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';

function pill(page: Page, name: string) {
  return page.getByTestId('routine-pills').getByRole('button', { name, exact: true });
}

// The pill row's own buttons, by name: a person mid-workout's pill reads "Resting Nate Workout in
// progress", and the account menu is also named after the account holder -- on a phone it sits at
// the end of the person bar, outside this row.
function personPill(page: Page, name: string) {
  return page.locator('.person-pill-scroll').getByRole('button', { name: new RegExp(`\\b${name}\\b`) });
}

// Every person's routines list the app fetches that already has `routine` on it, by person id. A list asked
// for before the save can still be on its way when the save is tapped, and counting it sent the test
// offline before Sam's new list had landed (lower, 2026-12-23).
function watchRoutineLists(page: Page, routine: string) {
  const fetched = new Set<string>();
  page.on('response', async (response) => {
    const match = response.url().match(/\/api\/people\/(\d+)\/routines(\?|$)/);
    if (!match || response.request().method() !== 'GET' || !response.ok()) return;
    // A fetch the save cancelled has no body to read.
    const body = await response.text().catch(() => '');
    if (body.includes(routine)) fetched.add(match[1]);
  });
  return fetched;
}

// A tab tap straight after reconnecting, retried until the screen changes (the reason is in
// parity-routine-start.spec.ts's copy of this).
async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

// "Who's doing this?" (phase 2b): a family routine started for two people at once. Starting writes
// nothing to the server -- the device names each person's run and their shared group key -- so the
// question, the start and each person's own card, position and pills must be the same with no
// signal as online. Once the sets land, the routine's page says when each of the others did it.
//
// Making the routine Family needs a connection (routine CRUD is gated), so the owner builds it
// online in setup. Everything from the Start tap on runs in the mode.
forEachConnectivityMode<Record<string, never>>('a family routine starts for everyone ticked, in every mode', {
  // Three serial writes (each person's set and the run's end), each starting two History syncs:
  // 11-14 s on a loaded lower, past the 15 s default once a backoff is in it (Duet loop 4, D11).
  drainTimeout: 45000,
  setup: async (page, request) => {
    const ownerEmail = await registerHousehold(page, request, 'Nate');
    await page.getByRole('button', { name: '+ Add person' }).click();
    await page.getByPlaceholder('Name', { exact: true }).fill('Sam');
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    await expect(personPill(page, 'Sam')).toBeVisible();
    await setEarlyAccess(request, ownerEmail);
    await page.reload();
    // Adding Sam switched to Sam; Nate builds it and starts it.
    await personPill(page, 'Nate').click();

    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Family Night');
    await addExerciseToRoutine(page, BENCH);
    await addExerciseToRoutine(page, PRESS);
    await page.getByRole('switch', { name: 'Family' }).check();
    // Saving refreshes every person's list the device holds, Sam's included, so Sam's card has the
    // routine with no signal. Only Nate's list is on screen; Sam's is fetched all the same.
    const fetched = watchRoutineLists(page, 'Family Night');
    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByText('Family Night', { exact: true })).toBeVisible();
    await expect.poll(() => fetched.size, {
      message: "both people's routines lists refetched after the save",
      // One request can use its full 15 s timeout before the app asks again.
      timeout: 30_000,
    }).toBe(2);
    return {};
  },

  navigate: async (page) => {
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await expect(page.getByText('Family Night', { exact: true })).toBeVisible();
  },

  act: async (page) => {
    await page.getByRole('button', { name: /^Start / }).click();
    const ask = page.getByRole('dialog', { name: "Who's doing this?" });
    // The first time, just the person starting it.
    await expect(ask.getByRole('checkbox', { name: 'Nate' })).toBeChecked();
    await expect(ask.getByRole('checkbox', { name: 'Sam' })).not.toBeChecked();
    await ask.getByRole('checkbox', { name: 'Sam' }).check();
    await ask.getByRole('button', { name: 'Start for 2' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Nate holds the device and is on the first step.
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(pill(page, `${BENCH}, done`)).toBeVisible();
  },

  assert: async (page) => {
    // Sam has their own run, at their own first step, with nothing logged.
    await personPill(page, 'Sam').click();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
    await expect(pill(page, `${BENCH}, done`)).toHaveCount(0);
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(pill(page, `${BENCH}, done`)).toBeVisible();
    await page.getByRole('button', { name: 'Next exercise' }).click();
    await expect(page.getByText('2 of 2', { exact: true })).toBeVisible();

    // Nate is where Nate left off, not where Sam is.
    await personPill(page, 'Nate').click();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
    await expect(pill(page, `${BENCH}, done`)).toBeVisible();

    // Each person's routine ends on its own sheet, and ending Nate's leaves Sam's running.
    await page.getByRole('button', { name: 'Next exercise' }).click();
    await page.getByRole('button', { name: 'End routine' }).click();
    const end = page.getByRole('dialog', { name: 'End Family Night?' });
    await expect(end.getByText(/ · 1st time$/)).toBeVisible();
    await end.getByRole('button', { name: 'End routine only' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await personPill(page, 'Sam').click();
    await expect(page.getByText('2 of 2', { exact: true })).toBeVisible();
    await personPill(page, 'Nate').click();
  },

  // Both runs reached the server: Nate's page for it says Sam did it too.
  afterReconnect: async (page) => {
    await openTab(page, 'Routines', /\/app\/routines(?:\?programs=true)?$/);
    await expect(page.getByText('Started today', { exact: true })).toBeVisible({ timeout: 15000 }); // one of its two exercises
    await chooseFromRoutineMenu(page, 'Family Night', 'View progress');
    const others = page.getByRole('region', { name: 'Who has it' });
    await expect(others.getByRole('listitem').filter({ hasText: 'Sam' })).toContainText('Today', { timeout: 15000 });
  },
});
