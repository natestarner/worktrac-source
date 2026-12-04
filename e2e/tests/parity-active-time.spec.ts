import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { logHoldAt, logSetButton, pickExercise, searchTrigger } from './support/exercises';
import { waitForOutboxDrain } from './support/offline';
import { forEachConnectivityMode } from './support/parity';

// Active time (2026-12-04): the time recorded on sets, added up. Trends charts it as the weekly
// "Time" option, and the consistency grid shades a day by its sets or its minutes, whichever is
// darker. Both read the History this device holds with the workout in progress folded in (queued
// sets included), so a long hold logged in ANY mode is on Trends at once, by one code path.
//
// The numbers are chosen so the minutes, not the sets, decide the square: a 1-minute hold, then a
// 25-minute one, is 2 sets (the palest step) and 26 minutes (the third step of four).

const EXERCISE = 'Wall Sit';

function todayKey() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

async function openTrends(page: Page) {
  await page.getByRole('link', { name: 'Trends' }).click();
  await expect(page).toHaveURL(/\/app\/trends/);
  await expect(page.getByText('Trends need a connection')).toBeHidden();
}

async function showActiveTime(page: Page) {
  await page.getByRole('group', { name: 'Weekly metric' }).getByRole('button', { name: 'Time', exact: true }).click();
  await expect(page.getByText('Active time per week (min)', { exact: true })).toBeVisible();
}

async function expectTodayShadedByMinutes(page: Page) {
  const today = page.getByTestId(`heat-${todayKey()}`);
  await expect(today).toHaveAccessibleName(/: 2 sets and 26 min active across 1 workout$/);
  await expect(today).toHaveAttribute('data-level', '3');
}

forEachConnectivityMode<void>('a long hold logged in any mode is active time on Trends at once', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Tamsin');
    await pickExercise(page, EXERCISE);
    await logHoldAt(page, 60);
    await waitForOutboxDrain(page);
    // The baseline hold is in History, and on the grid, before any mode cuts the network.
    await openTrends(page);
    await expect(page.getByTestId(`heat-${todayKey()}`)).toHaveAccessibleName(/: 1 set and 1 min active across 1 workout$/);
    await page.waitForLoadState('networkidle');
  },

  async navigate(page) {
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    const picker = searchTrigger(page);
    await expect(picker.or(logSetButton(page)).first()).toBeVisible();
    if (await picker.isVisible()) await pickExercise(page, EXERCISE);
    await expect(logSetButton(page)).toBeVisible();
  },

  // Longer than the baseline, so it is a Longest time record and logHoldAt dismisses the card.
  async act(page) {
    await logHoldAt(page, 25 * 60);
  },

  // Mode-independent, deliberately: this IS the parity claim.
  async assert(page) {
    await openTrends(page);
    await showActiveTime(page);
    await expectTodayShadedByMinutes(page);
  },

  // Synced: the same reading, from the server's History rather than the queue.
  async afterReconnect(page) {
    await page.reload();
    await openTrends(page);
    await showActiveTime(page);
    await expectTodayShadedByMinutes(page);
  },
});
