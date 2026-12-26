import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, pickExercise, tapLogSet, showMyRoutines } from './support/exercises';
import { anyChangesWaiting, goHardOffline, goOnline, outboxCountText, waitForOutboxDrain } from './support/offline';
import { historyAction, historyMenu } from './support/history';
import { openAppSetting } from './support/appSettings';

// PR 3 of offline mode: the outbox count is surfaced ("N changes waiting to sync"), and online-only
// (Tier 3) actions are gated with OfflineDisabledWrap/useRequireOnline (disabled control + tooltip,
// or a calm "needs a connection" toast) instead of failing outright or, worse, queuing a
// non-idempotent write. These flows don't need the service worker, so they run everywhere.
test.describe('Offline mode — sync-count UX and Tier-3 gating', () => {
  test('the offline banner reports how many changes are waiting to sync', async ({ page, request }) => {
    await registerHousehold(page, request, 'Quinn');
    await pickExercise(page, 'Barbell Bench Press');

    await goHardOffline(page);
    await tapLogSet(page);
    await dismissPrCelebration(page);

    await expect(outboxCountText(page, 1)).toBeVisible();

    await goOnline(page);
    await expect(anyChangesWaiting(page)).toBeHidden();
  });

  // In History's ··· sheet (Duet loop 4): disabled, and the reason is a visible line under each, since
  // the wrap's title tooltip never shows to a finger. The sheet is there once something is logged
  // (Duet loop 5, N31), so this logs a set first.
  test('logging a past workout and exporting are disabled offline, saying they need a connection', async ({ page, request }) => {
    await registerHousehold(page, request, 'Rowan');
    await pickExercise(page, 'Barbell Bench Press');
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await waitForOutboxDrain(page);

    await page.getByRole('link', { name: 'History' }).click();
    await expect(page.getByRole('button', { name: 'History actions' })).toBeVisible();
    await goHardOffline(page);

    const logPast = await historyAction(page, 'Log a past workout');
    await expect(logPast).toBeDisabled();
    await expect(logPast).toHaveAttribute('title', /needs a connection/i);
    await expect(logPast).toContainText('Needs a connection.');

    const exportButton = historyMenu(page).getByRole('button', { name: 'Export data', exact: true });
    await expect(exportButton).toBeDisabled();
    await expect(exportButton).toHaveAttribute('title', /needs a connection/i);

    await goOnline(page);
    await expect(logPast).toBeEnabled();
    await expect(logPast).not.toContainText('Needs a connection.');
  });

  // Before anything is logged there is no ··· sheet: the empty state offers Log a past workout itself,
  // gated the same way (Duet loop 5, N31).
  test("a brand-new person's empty History greys its Log a past workout offline", async ({ page, request }) => {
    await registerHousehold(page, request, 'Remy');

    await page.getByRole('link', { name: 'History' }).click();
    const logPast = page.locator('.empty-state').getByRole('button', { name: 'Log a past workout', exact: true });
    await expect(logPast).toBeEnabled();
    await expect(page.getByRole('button', { name: 'History actions' })).toHaveCount(0);

    await goHardOffline(page);
    await expect(logPast).toBeDisabled();

    await goOnline(page);
    await expect(logPast).toBeEnabled();
  });

  test('adding a person and creating a routine are disabled offline', async ({ page, request }) => {
    await registerHousehold(page, request, 'Sasha');
    await goHardOffline(page);

    const addPerson = page.getByRole('button', { name: '+ Add person' });
    await expect(addPerson).toBeDisabled();
    await expect(addPerson).toHaveAttribute('title', /needs a connection/i);
    // A phone has no tooltip, so a tap says why too. force: Playwright waits out aria-disabled.
    await addPerson.click({ force: true });
    await expect(page.locator('.toast')).toHaveText('Adding a person needs a connection.');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('link', { name: 'Routines' }).click();
    await showMyRoutines(page);
    const newRoutine = page.getByRole('button', { name: 'New routine' });
    await expect(newRoutine).toBeDisabled();
    await expect(newRoutine).toHaveAttribute('title', /needs a connection/i);
    await newRoutine.click({ force: true });
    await expect(page.locator('.toast')).toHaveText('Creating a routine needs a connection.');
    await expect(page).toHaveURL(/\/app\/routines$/);

    await goOnline(page);
    await expect(addPerson).toBeEnabled();
  });

  test('changing the default unit is disabled offline', async ({ page, request }) => {
    await registerHousehold(page, request, 'Ellis');
    await openAppSetting(page, 'Units');

    await goHardOffline(page);
    const kgButton = page.getByRole('button', { name: 'kg', exact: true });
    await expect(kgButton).toBeDisabled();
    await expect(kgButton).toHaveAttribute('title', /needs a connection/i);

    await goOnline(page);
    await expect(kgButton).toBeEnabled();
  });
});
