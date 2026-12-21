import { expect, type Page } from '@playwright/test';

// History's two actions (Log a past workout, Export data) live in its "History actions" (···) sheet
// since Duet loop 4. Opens the sheet if it isn't open and returns the named action inside it. A click
// on an action closes the sheet; anything that only LOOKS at one should `closeHistoryMenu` after.
export function historyMenu(page: Page) {
  return page.getByRole('dialog', { name: 'History', exact: true });
}

export async function historyAction(page: Page, name: 'Log a past workout' | 'Export data') {
  const menu = historyMenu(page);
  if (!(await menu.isVisible())) {
    await page.getByRole('button', { name: 'History actions' }).click();
    await expect(menu).toBeVisible();
  }
  return menu.getByRole('button', { name, exact: true });
}

export async function closeHistoryMenu(page: Page) {
  await page.keyboard.press('Escape');
  await expect(historyMenu(page)).toBeHidden();
}
