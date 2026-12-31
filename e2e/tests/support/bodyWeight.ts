import { leaveAccountPages } from './accountPages';
import { expect, type Page } from '@playwright/test';
import { leaveAppSettings, openAppSetting } from './appSettings';

export async function turnOnBodyWeight(page: Page, name: string) {
  await openAppSetting(page, 'Body weight');
  await page.getByRole('switch', { name }).click();
  await page.getByRole('dialog', { name: `Is ${name} 18 or older?` }).getByRole('button', { name: 'Yes, turn on' }).click();
  await expect(page.getByRole('switch', { name })).toBeChecked();
  await leaveAppSettings(page);
}

export async function openBodyWeight(page: Page) {
  await leaveAccountPages(page);
  await page.locator('.account-menu').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Body weight' }).click();
  await expect(page.getByRole('heading', { name: 'Body weight', exact: true })).toBeVisible();
}

export async function addWeight(page: Page, weight: string, { daysAgo = 0 } = {}) {
  await page.getByRole('button', { name: 'Add weight' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add weight' });
  if (daysAgo > 0) {
    await sheet.getByRole('button', { name: /^Day/ }).click();
    await sheet.locator('[data-selected]').press('ArrowLeft');
    for (let i = 1; i < daysAgo; i += 1) await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
  }
  const box = sheet.getByRole('textbox', { name: /^Body weight/ });
  await box.click();
  await box.fill(weight);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
}
