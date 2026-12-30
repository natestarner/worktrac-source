import { expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, setStepperPair, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

// PRs and Trends before anything is logged (Nate, 2026-12-30, "Pick your first one"): Trends has this week with today
// waiting, and PRs asks where to start and leads straight to a first set. Read off this device in every mode.
forEachConnectivityMode<void>('the empty PRs page leads to a first set, and both pages fill in, in every mode', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Petra');
    await openTab(page, 'PRs', /\/app\/prs$/);
    await expect(page.getByRole('button', { name: 'Barbell Bench Press' })).toBeVisible();
  },

  async navigate(page) {
    await openTab(page, 'Trends', /\/app\/trends$/);
    await expect(page.getByRole('heading', { name: 'Your first week' })).toBeVisible();
    await expect(page.locator('.first-week li[aria-current=date]')).toContainText('Today');
    await openTab(page, 'PRs', /\/app\/prs$/);
    await expect(page.getByRole('heading', { name: 'Where will you start?' })).toBeVisible();
  },

  async act(page) {
    await page.getByRole('button', { name: 'Or search all exercises' }).click();
    await expect(page.getByRole('searchbox').or(page.getByPlaceholder('Search all exercises')).first()).toBeVisible();
    await page.goBack();
    await page.getByRole('button', { name: 'Barbell Bench Press' }).click();
    await setStepperPair(page, 95, 8);
    await tapLogSet(page);
    await dismissPrCelebration(page);
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    await openTab(page, 'PRs', /\/app\/prs$/);
    await expect(page.getByRole('heading', { name: 'Where will you start?' })).toHaveCount(0);
    await expect(page.locator('.pr-list').getByText('Barbell Bench Press')).toBeVisible();
    await openTab(page, 'Trends', /\/app\/trends$/);
    await expect(page.getByRole('heading', { name: 'Your first week' })).toHaveCount(0);
  },
});
