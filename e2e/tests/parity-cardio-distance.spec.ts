import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, endWorkout, logSetButton, pickExercise, searchTrigger, setHoldSeconds } from './support/exercises';
import { waitForOutboxDrain } from './support/offline';
import { forEachConnectivityMode } from './support/parity';

// PARITY spec: a run with a distance, across online / lie-fi / hard-offline / pinned-offline from one
// assertion body. The distance travels every path a set's time does (the queued write, the row drawn
// from it, the edit queued behind it, History and the PRs board worked out on the device), and each one
// names its fields, so one that is missed shows a run as a bare time in some modes and not others.

const RUN = 'Run';

const distance = (page: Page) => page.getByLabel(/^Distance \(/);
const setRow = (page: Page, text: string) => page.locator('.log-sets-list').getByText(text);

async function enterDistance(page: Page, value: string) {
  await distance(page).fill(value);
  await distance(page).press('Enter');
}

async function logRun(page: Page, miles: string, seconds: number) {
  await enterDistance(page, miles);
  await setHoldSeconds(page, seconds);
  await logSetButton(page).click();
}

forEachConnectivityMode<void>('a run logs, corrects and reads back with its distance', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Marlow');
    await pickExercise(page, RUN);
    // Nothing to fill in from, so nothing is made up.
    await expect(page.getByRole('button', { name: 'Enter a time' })).toBeDisabled();
    await logRun(page, '3', 27 * 60);
    await dismissPrCelebration(page);
    await waitForOutboxDrain(page);
    await expect(setRow(page, '3 mi · 27:00')).toBeVisible();
    // The run to beat is an earlier workout's: a first workout is quiet (first-time-celebration.spec.ts).
    await endWorkout(page);
    await expect(page.getByRole('button', { name: 'End workout' })).toHaveCount(0);
    await waitForOutboxDrain(page);
    const back = page.getByRole('button', { name: '← Log' });
    if (await back.isVisible()) await back.click();
    await pickExercise(page, RUN);
    await expect(distance(page)).toHaveValue('3');
    await page.waitForLoadState('networkidle');
  },

  async navigate(page) {
    // Some modes start from a reload, which opens the picker rather than the exercise.
    const picker = searchTrigger(page);
    await expect(picker.or(distance(page)).first()).toBeVisible();
    if (await picker.isVisible()) await pickExercise(page, RUN);
    await expect(distance(page)).toHaveValue('3');
  },

  async act(page) {
    await logRun(page, '4', 35 * 60);
    await expect(page.getByText('New PR!')).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText('Longest distance');
    await expect(page.getByRole('dialog')).toContainText('8:45 /mi');
    await dismissPrCelebration(page);
    // Corrected straight away, while it may still be waiting to sync.
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Edit set' });
    await sheet.getByLabel('Distance (mi)').fill('4.1');
    await sheet.getByLabel('Distance (mi)').press('Enter');
    await expect(sheet.getByText('8:32 /mi')).toBeVisible();
    await sheet.getByRole('button', { name: 'Save' }).click();
    // The unit, offline too: the one part of Customize that needs no connection.
    await page.getByRole('button', { name: /^Customize/ }).click();
    await page.getByRole('button', { name: 'Kilometers' }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByLabel('Distance (km)')).toBeVisible();
  },

  async assert(page) {
    await expect(setRow(page, '4.1 mi · 35:00')).toBeVisible();
    await page.getByRole('link', { name: 'PRs' }).click();
    const row = page.getByTestId('pr-row').filter({ hasText: RUN });
    await expect(row).toContainText('4.1 mi');
    await page.getByLabel('Record', { exact: true }).selectOption({ label: 'Pace' });
    await expect(row).toContainText('8:32 /mi');
    await expect(row).toContainText('4.1 mi in 35:00');
  },

  async afterReconnect(page) {
    await page.reload();
    await page.getByRole('link', { name: 'History' }).click();
    await expect(page.getByText('4.1mi · 35:00', { exact: true })).toBeVisible();
    await expect(page.getByText('3mi · 27:00', { exact: true })).toBeVisible();
  },
});
