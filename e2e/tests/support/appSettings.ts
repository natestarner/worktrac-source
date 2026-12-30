import type { Page } from '@playwright/test';
import { leaveAccountPages } from './accountPages';

// App settings is a list with a page per setting since Duet loop 5 (N14): /app/settings lists them,
// and /app/settings/<id> is one setting's page (units, privacy, muscles, offline, rest, steppers,
// tags, ai, data). A spec that used to find a control on the one long page opens its setting first.
//
// The rows are links named by the setting's title followed by its value ("Units lb", "Rest timer
// On for 2 of 2"), hence the anchored match.
export async function openAppSettingsList(page: Page) {
  await leaveAccountPages(page);
  await page.locator('.account-menu').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'App settings' }).click();
}

export function appSettingRow(page: Page, title: string) {
  return page
    .getByRole('navigation', { name: 'App settings' })
    .getByRole('link', { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) });
}

export async function openAppSetting(page: Page, title: string) {
  await openAppSettingsList(page);
  await appSettingRow(page, title).click();
  await page.getByRole('heading', { name: title, exact: true }).waitFor();
}

// Back from a setting's page to the list.
export async function backToAppSettings(page: Page) {
  await page.getByRole('button', { name: '← Back' }).click();
  await page.getByRole('navigation', { name: 'App settings' }).waitFor();
}

// Every on/off setting is a role="switch" since N14 (it was an Off | On pair of buttons). Sets it to
// the state asked for, clicking only if it is not already there, so a spec reads like the pair did
// ("turn it On") rather than like a toggle whose result depends on where it started.
export async function setSwitch(page: Page, name: string, on: boolean) {
  const control = page.getByRole('switch', { name, exact: true });
  if ((await control.getAttribute('aria-checked')) !== String(on)) await control.click();
  await control.and(page.locator(`[aria-checked="${on}"]`)).waitFor();
}

// From a setting's page back to wherever App settings was opened from: the page's back link returns
// to the list, the list's to the screen before it. The account pages have no names and no tabs, so this is
// the way to somebody else or to a tab.
export async function leaveAppSettings(page: Page) {
  await leaveAccountPages(page);
}
