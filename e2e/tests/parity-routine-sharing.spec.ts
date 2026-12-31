import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, startNewRoutine } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { chooseFromRoutineMenu, routineCard } from './support/routineCards';

// Sharing a routine by link, and adding one (Duet loop 2).
//
// Share, Stop sharing, Start and Add it for later are online-only writes (useGatedMutation: a copy is not idempotent on
// replay, and the link must come from the server), so they happen online: Share in setup, Add after
// reconnecting. What must hold in every mode is the page in between: a shared routine this device
// has opened once is there to read again, with its Start offered, never a blank page, an "isn't
// active" for a link we could not check, or a spinner. And once connected, Add makes exactly one
// copy, which the page then knows about.

const NAME = 'Zorp Share Day';
const BENCH = 'Barbell Bench Press';

// The link opened inside the app, as the App Store app does when iOS hands it a /r/ link (AASA). A
// page load would be the browser's own fetch of the page, which offline has nothing to do with this
// flow.
async function openInApp(page: Page, path: string) {
  await page.evaluate((to) => {
    window.history.pushState({}, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

forEachConnectivityMode<{ code: string }>('a shared routine opened once reads the same in every mode, and Add makes one copy', {
  async setup(page, request) {
    // The adder: this page.
    await registerHousehold(page, request, 'Fran');
    const origin = new URL(page.url()).origin;

    // The sharer, on another device: builds a routine and shares it from the ⋯ menu.
    const device = await page.context().browser()!.newContext({ baseURL: origin });
    const sharer = await device.newPage();
    await registerHousehold(sharer, request, 'Pat');
    await sharer.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(sharer);
    await sharer.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExerciseToRoutine(sharer, BENCH);
    await sharer.getByRole('button', { name: 'Save routine' }).click();
    await expect(routineCard(sharer, NAME)).toBeVisible();

    await chooseFromRoutineMenu(sharer, NAME, 'Share\u2026');
    const sheet = sharer.getByRole('dialog', { name: `Share ${NAME}` });
    const link = sheet.getByLabel('Routine link');
    await expect(link).toHaveText(/\/r\/[A-Za-z0-9]{10}$/);
    const code = (await link.textContent())!.trim().slice(-10);
    // What the link shows, read from the link itself.
    await expect(sheet.getByRole('region', { name: 'What the link shows' })).toContainText(BENCH);
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(routineCard(sharer, NAME).getByText('Shared', { exact: true })).toBeVisible();
    await device.close();

    // The adder opens the link once, online: /r/ becomes the page inside the app.
    await page.goto(`/r/${code}`);
    await expect(page).toHaveURL(new RegExp(`/app/shared/${code}$`));
    await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
    return { code };
  },

  async navigate(page, { code }) {
    await openInApp(page, `/app/shared/${code}`);
  },

  async act(page) {
    await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
  },

  // Mode-independent: this IS the parity claim.
  async assert(page, _state, { mode }) {
    await expect(page.getByText('Shared by Pat', { exact: true })).toBeVisible();
    await expect(page.getByText(BENCH, { exact: true })).toBeVisible();
    // The cover (Duet loop 4) draws its exercises in every mode: the pictures are app files.
    await expect(page.getByTestId('routine-drawings').first()).toBeVisible();
    await expect(page.getByRole('button', { name: `Start ${NAME}` })).toBeVisible();
    await expect(page.getByText("This link isn't active")).toHaveCount(0);
    // Starting it saves it first, which is online-only, and says so in words where the app knows it is offline (useOnlineStatus:
    // never under lie-fi, where the server may still answer).
    const offline = mode === 'hard-offline' || mode === 'pinned-offline';
    await expect(page.getByText('Saving a routine needs a connection.', { exact: true })).toHaveCount(offline ? 1 : 0);
  },

  // Connected again: Add makes the copy and opens it; a second Add opens the same one; the list holds
  // exactly one; the page now says it is in your routines.
  async afterReconnect(page, { code }) {
    const add = page.getByRole('button', { name: 'Add it for later' });
    await expect(add).toBeEnabled({ timeout: 15000 });
    await add.click();
    await expect(page).toHaveURL(/\/app\/routines\/\d+$/, { timeout: 15000 });
    await expect(page.getByText(`Added ${NAME} to your routines`, { exact: true })).toBeVisible();
    const copyUrl = page.url();

    await openInApp(page, `/app/shared/${code}`);
    await expect(page.getByText('In your routines.', { exact: true })).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page).toHaveURL(copyUrl);

    await page.getByRole('link', { name: 'Routines' }).click();
    await expect(routineCard(page, NAME)).toHaveCount(1);
  },
});
