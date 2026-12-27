import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { logSetAt, pickExercise, searchTrigger } from './support/exercises';
import { waitForOutboxDrain } from './support/offline';
import { forEachConnectivityMode } from './support/parity';

// PARITY spec: marking warm-ups, across online / lie-fi / hard-offline / pinned-offline from one assertion
// body. The mark is an edit queued behind the set's own write, so a set still waiting to sync takes it like
// any other, and everything worked out from the sets on the device has to leave the warm-up out in every mode.

const LIFT = 'Barbell Bench Press';

const row = (page: Page, numbers: string) =>
  page.locator('.log-sets-list > div').filter({ has: page.getByText(numbers, { exact: true }) });
const mark = (page: Page, numbers: string) => row(page, numbers).getByRole('button', { name: 'Warm-up' });

forEachConnectivityMode<void>('a set marked as a warm-up counts for nothing but the workout, and can be unmarked', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Odette');
    await pickExercise(page, LIFT);
    await logSetAt(page, 45, 10);
    await waitForOutboxDrain(page);
    await page.waitForLoadState('networkidle');
  },

  async navigate(page) {
    // Some modes start from a reload, which opens the picker rather than the exercise.
    const list = page.locator('.log-sets-list');
    await expect(searchTrigger(page).or(list).first()).toBeVisible();
    if (!(await list.isVisible())) await pickExercise(page, LIFT);
    await expect(row(page, '45 lb × 10')).toBeVisible();
  },

  async act(page) {
    await expect(page.getByText('Warm-up? Tap its number')).toBeVisible();
    // One that had already synced, and one logged in this mode: a mistyped 315 that takes the record.
    await mark(page, '45 lb × 10').click();
    await logSetAt(page, 185, 5);
    await logSetAt(page, 315, 1);
    await expect(row(page, '315 lb × 1')).toContainText('Set 2');
    await mark(page, '315 lb × 1').click();
    // And one marked by mistake.
    await mark(page, '185 lb × 5').click();
    await expect(row(page, '185 lb × 5')).toContainText('Warm-up set');
    await mark(page, '185 lb × 5').click();
  },

  async assert(page) {
    await expect(row(page, '45 lb × 10')).toContainText('Warm-up set');
    await expect(row(page, '185 lb × 5')).toContainText('Set 1');
    await expect(row(page, '315 lb × 1')).toContainText('Warm-up set');
    await expect(page.getByText('Warm-up? Tap its number')).toHaveCount(0);
    // The next set starts from the last one that counts.
    await expect(page.getByRole('textbox', { name: /^Weight \(/ })).toHaveValue('185');
  },

  async afterReconnect(page) {
    // The record is the set that counts, from the server's own answer.
    await page.reload();
    await page.getByRole('link', { name: 'PRs' }).click();
    const board = page.getByTestId('pr-row').filter({ hasText: LIFT });
    await expect(board).toContainText('185');
    await expect(board).not.toContainText('315');

    await page.getByRole('link', { name: 'History' }).click();
    const warmups = page.locator('.set-pill--warmup');
    await expect(warmups).toHaveCount(2);
    await expect(warmups.filter({ hasText: '315lb×1' })).toBeVisible();
  },
});
