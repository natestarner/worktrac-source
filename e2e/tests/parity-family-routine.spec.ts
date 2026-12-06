import { expect, Page } from '@playwright/test';
import { addMemberLogin, loginAs, registerHousehold, setEarlyAccess } from './support/auth';
import { addExerciseToRoutine, dismissPrCelebration, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';

function pill(page: Page, name: string) {
  return page.getByTestId('routine-pills').getByRole('button', { name, exact: true });
}

// A tab tap straight after reconnecting, retried until the screen changes (the reason is in
// parity-routine-start.spec.ts's copy of this).
async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

// A family routine somebody else manages (phase 2a), started by a member. Nothing about running it
// is new -- it is the member's own run, logged into the member's own workout -- but the routine
// comes from somebody else's person, so this proves the member's device holds it like their own:
// listed in the Family group, startable, finished to Routine complete, and counted once it lands,
// the same in every mode.
//
// Sharing a routine needs a connection (routine CRUD is gated), so the owner builds it online in
// setup, and the member signs in and opens Routines online once so the list is on the device, as it
// is for anyone who has used the app. Everything from the Routines tab on runs in the mode.
forEachConnectivityMode<{ personName: string }>('a member runs a family routine, in every mode', {
  setup: async (page, request) => {
    const ownerEmail = await registerHousehold(page, request, 'Nate');
    await page.getByRole('button', { name: '+ Add person' }).click();
    await page.getByPlaceholder('Name', { exact: true }).fill('Sam');
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.locator('.app-chrome').getByRole('button', { name: 'Sam', exact: true })).toBeVisible();
    await setEarlyAccess(request, ownerEmail);
    await page.reload();
    // Adding Sam switched to Sam; the routine goes in Nate's own list, so Sam doesn't manage it.
    await page.locator('.app-chrome').getByRole('button', { name: 'Nate', exact: true }).click();

    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: 'New routine' }).click();
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Family Night');
    await addExerciseToRoutine(page, BENCH);
    await addExerciseToRoutine(page, PRESS);
    await page.getByRole('checkbox', { name: 'Family' }).check();
    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByText('Family Night', { exact: true })).toBeVisible();

    const sam = await addMemberLogin(page, request, ownerEmail, 'Sam');
    await loginAs(page, sam.email, sam.password);
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await expect(page.getByText('Managed by Nate', { exact: true })).toBeVisible();
    return { personName: 'Sam' };
  },

  navigate: async (page) => {
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await expect(page.getByText('Managed by Nate', { exact: true })).toBeVisible();
  },

  act: async (page) => {
    await page.getByRole('button', { name: 'Start routine' }).click();
    await expect(page.getByText('1 of 2')).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
  },

  assert: async (page, { personName }) => {
    await expect(pill(page, `${BENCH}, done`)).toBeVisible();
    await page.getByRole('button', { name: 'Next exercise' }).click();
    await expect(page.getByText('2 of 2')).toBeVisible();
    await page.getByRole('button', { name: 'Finish routine' }).click();
    const ask = page.getByRole('dialog', { name: 'End Family Night?' });
    await ask.getByRole('button', { name: 'End routine only' }).click();

    const complete = page.getByRole('dialog', { name: 'Family Night complete' });
    await expect(complete.getByText(new RegExp(`^\\d+ min · ${personName} · 1st time$`))).toBeVisible();
    await complete.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Session in progress')).toBeVisible();
  },

  // The run reached the server under the member's own person: their list counts it, and their
  // History names the routine on the workout.
  afterReconnect: async (page) => {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(page.getByText(/^Done once · last /)).toBeVisible({ timeout: 15000 });
    await openTab(page, 'History', /\/app\/history$/);
    await expect(page.locator('.history-block-routine').first()).toHaveText('Family Night', { timeout: 15000 });
  },
});
