import { expect, test, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { chooseFromRoutineMenu, openRoutineMenu, routineCard, routineMenuItem } from './support/routineCards';

// "Pat updated this routine": a copy made from a link, after its creator changes the original.
//
// Update my copy and Keep mine are online-only writes (useGatedMutation: the server matches the steps
// and checks the version the person was shown), so they are pressed after reconnecting. What must hold in
// every mode is what comes before: the line on the card, from the list this device holds, and what
// changed, once it has been read here. Then Update changes the copy once and the line goes.

const NAME = 'Zorp Update Day';
const BENCH = 'Barbell Bench Press';
const PLANK = 'Plank';
const LINE = `Pat updated ${NAME}. See what changed`;

async function openRoutines(page: Page) {
  await page.getByRole('link', { name: 'Routines' }).click();
}

forEachConnectivityMode('what a creator changed reads the same in every mode, and Update takes it once', {
  async setup(page, request) {
    // Two households, a shared routine and an update: 34s on an idle lower, and 59s to 70s of the 70s
    // allowed in every nightly since 2026-12-25.
    test.slow();
    await registerHousehold(page, request, 'Fran');
    const origin = new URL(page.url()).origin;

    // Pat, on another device, shares a routine; Fran adds it.
    const device = await page.context().browser()!.newContext({ baseURL: origin });
    const pat = await device.newPage();
    await registerHousehold(pat, request, 'Pat');
    await openRoutines(pat);
    await startNewRoutine(pat);
    await pat.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExerciseToRoutine(pat, BENCH);
    await pat.getByRole('button', { name: 'Save routine' }).click();
    await chooseFromRoutineMenu(pat, NAME, 'Share\u2026');
    const link = pat.getByLabel('Routine link');
    await expect(link).toHaveText(/\/r\/[A-Za-z0-9]{10}$/);
    const code = (await link.textContent())!.trim().slice(-10);
    await pat.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

    await page.goto(`/r/${code}`);
    await page.getByRole('button', { name: 'Add it for later' }).click();
    await expect(page).toHaveURL(/\/app\/routines\/\d+$/, { timeout: 15000 });

    // Pat adds an exercise to the original.
    await chooseFromRoutineMenu(pat, NAME, 'Edit');
    await expect(routineBuilder(pat)).toBeVisible();
    await addExerciseToRoutine(pat, PLANK);
    await pat.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(routineCard(pat, NAME).getByText('2 exercises')).toBeVisible();
    await device.close();

    // Fran's next look at the list has the line; opening it once reads the changes onto this device.
    await page.reload();
    await openRoutines(page);
    await page.getByRole('button', { name: LINE }).click();
    await expect(page.getByRole('region', { name: 'Added' })).toContainText(PLANK);
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  },

  async navigate(page) {
    await openRoutines(page);
  },

  async act(page) {
    await routineCard(page, NAME).getByRole('button', { name: LINE }).click();
  },

  // Mode-independent: this IS the parity claim.
  async assert(page, _state, { mode }) {
    const sheet = page.getByRole('dialog', { name: `Pat updated ${NAME}` });
    await expect(sheet.getByRole('region', { name: 'Added' })).toContainText(PLANK);
    await expect(sheet.getByText(/weights and reps stay/)).toBeVisible();
    // Both answers are off only where the app knows it is offline (useOnlineStatus: never lie-fi).
    const offline = mode === 'hard-offline' || mode === 'pinned-offline';
    for (const name of ['Keep mine', 'Update my copy']) {
      await expect(sheet.getByRole('button', { name })).toBeEnabled({ enabled: !offline });
    }
    // Nothing has changed until Fran says so.
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(routineCard(page, NAME).getByText('1 exercise')).toBeVisible();
  },

  async afterReconnect(page) {
    const menu = await openRoutineMenu(page, NAME);
    await routineMenuItem(menu, 'See original').click();
    await expect(page.getByText('In your routines.', { exact: true })).toBeVisible({ timeout: 15000 });
    // The original's page offers the same sheet.
    await page.getByRole('button', { name: 'See what changed' }).click();
    const update = page.getByRole('button', { name: 'Update my copy' });
    await expect(update).toBeEnabled({ timeout: 15000 });
    await update.click();
    await expect(page.getByText('Updated to Pat\u2019s latest. Your weights stayed.')).toBeVisible({ timeout: 15000 });

    await openRoutines(page);
    await expect(routineCard(page, NAME).getByText('2 exercises')).toBeVisible();
    await expect(page.getByRole('button', { name: LINE })).toHaveCount(0);
  },
});
