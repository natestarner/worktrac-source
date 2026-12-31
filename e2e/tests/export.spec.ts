import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { pickExercise, prCelebration, tapLogSet } from './support/exercises';
import { historyAction, closeHistoryMenu } from './support/history';
import { openAppSetting } from './support/appSettings';
import { leaveAccountPages } from './support/accountPages';

test.describe('CSV export', () => {
  test('exporting data from History triggers a file download', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');

    // Log a set first so the export isn't trivially empty.
    await pickExercise(page, 'Barbell Bench Press');
    await tapLogSet(page);
    await expect(prCelebration(page)).toBeVisible();
    await prCelebration(page).click({ force: true });

    await page.getByRole('link', { name: 'History' }).click();
    const downloadPromise = page.waitForEvent('download');
    await (await historyAction(page, 'Export data')).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/^Casey-workout-data-\d{4}-\d{2}-\d{2}\.csv$/);
  });

  // Offering a control that would only ever produce an empty file reads as unfinished, not as
  // "nothing here yet". Until this person has logged something History offers no ··· menu at all
  // (Duet loop 5, N31: its empty state has its own Log a workout), and Settings' export -- which
  // covers anyone in the household -- stays disabled; both are there the moment something is.
  test('export is not offered until something has been logged, then it is', async ({ page, request }) => {
    await registerHousehold(page, request, 'Drew');

    await page.getByRole('link', { name: 'History' }).click();
    // A positive signal first: an absence passes on a page that hasn't drawn yet.
    await expect(page.getByRole('button', { name: 'Log a workout', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'History actions' })).toHaveCount(0);

    await openAppSetting(page, 'Data');
    const settingsExport = page.getByRole('button', { name: 'Export all data' });
    await expect(settingsExport).toBeDisabled();

    await leaveAccountPages(page);
    await page.getByRole('link', { name: 'Log' }).click();
    await pickExercise(page, 'Barbell Bench Press');
    await tapLogSet(page);
    await expect(prCelebration(page)).toBeVisible();
    await prCelebration(page).click({ force: true });

    await page.getByRole('link', { name: 'History' }).click();
    await expect(await historyAction(page, 'Export data')).toBeEnabled();
    await closeHistoryMenu(page);

    await openAppSetting(page, 'Data');
    await expect(settingsExport).toBeEnabled();
  });
});
