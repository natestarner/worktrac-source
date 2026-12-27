import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addWeight, openBodyWeight, turnOnBodyWeight } from './support/bodyWeight';
import { forEachConnectivityMode } from './support/parity';

// PARITY spec: a body weight added, changed and removed, across online / lie-fi / hard-offline / pinned-offline
// from one assertion body.

const figure = (page: Page) => page.getByTestId('body-weight-figure');
const days = (page: Page) => page.getByRole('region', { name: 'All weights' }).getByRole('listitem');

async function onlyTodays(page: Page) {
  await expect(figure(page)).toHaveText('182.6 lb');
  await expect(days(page)).toHaveCount(1);
}

forEachConnectivityMode<void>('A body weight is added, changed and removed', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Tamsin');
    await turnOnBodyWeight(page, 'Tamsin');
    await openBodyWeight(page);
    await addWeight(page, '184.5', { daysAgo: 1 });
    await expect(figure(page)).toHaveText('184.5 lb');
  },

  async navigate(page) {
    await openBodyWeight(page);
  },

  async act(page) {
    // Today's, starting from yesterday's; then a correction; then yesterday's is removed.
    await addWeight(page, '183');
    await expect(figure(page)).toHaveText('183.0 lb');
    await expect(page.getByText(/^−1\.5 lb since/)).toBeVisible();

    await days(page).first().getByRole('button').click();
    const change = page.getByRole('dialog', { name: 'Change weight' });
    await change.getByRole('button', { name: '−', exact: true }).click();
    await change.getByRole('button', { name: '−', exact: true }).click();
    await change.getByRole('button', { name: 'Save' }).click();
    await expect(figure(page)).toHaveText('182.6 lb');

    await days(page).last().getByRole('button').click();
    await page.getByRole('button', { name: 'Remove this weight' }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
  },

  assert: onlyTodays,

  async afterReconnect(page) {
    await page.reload();
    await onlyTodays(page);
  },
});
