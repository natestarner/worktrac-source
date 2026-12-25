import { expect, type Page } from '@playwright/test';

// History's two actions (Log a past workout, Export data) live in its "History actions" (···) sheet
// since Duet loop 4. Opens the sheet if it isn't open and returns the named action inside it. A click
// on an action closes the sheet; anything that only LOOKS at one should `closeHistoryMenu` after.
export function historyMenu(page: Page) {
  return page.getByRole('dialog', { name: 'History', exact: true });
}

//
// A person with nothing logged has no ··· menu (Duet loop 5, N31): their empty state offers "Log a
// past workout" itself, and there is nothing to export. So for that action this waits for whichever
// of the two is on screen and returns the empty state's own control when that is the one.
export async function historyAction(page: Page, name: 'Log a past workout' | 'Export data') {
  const menu = historyMenu(page);
  if (await menu.isVisible()) return menu.getByRole('button', { name, exact: true });

  const trigger = page.getByRole('button', { name: 'History actions' });
  if (name === 'Log a past workout') {
    const emptyStateLink = page.locator('.empty-state').getByRole('button', { name, exact: true });
    await expect(trigger.or(emptyStateLink)).toBeVisible();
    if (await emptyStateLink.isVisible()) return emptyStateLink;
  }
  await trigger.click();
  await expect(menu).toBeVisible();
  return menu.getByRole('button', { name, exact: true });
}

// Opens "Log a past workout", from whichever of the two is on screen, and retries if History swaps
// one for the other under the click: the empty state's link goes the moment History's first
// workouts land, and a locator chosen just before that would wait on a link that is gone.
export async function openLogPastWorkout(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Log a past workout' });
  const emptyStateLink = page.locator('.empty-state').getByRole('button', { name: 'Log a past workout', exact: true });
  const trigger = page.getByRole('button', { name: 'History actions' });
  await expect(async () => {
    if (!(await dialog.isVisible())) {
      if (await historyMenu(page).isVisible()) {
        await historyMenu(page).getByRole('button', { name: 'Log a past workout', exact: true }).click({ timeout: 2000 });
      } else if (await emptyStateLink.isVisible()) {
        await emptyStateLink.click({ timeout: 2000 });
      } else {
        await trigger.click({ timeout: 2000 });
      }
    }
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20000 });
}

export async function closeHistoryMenu(page: Page) {
  await page.keyboard.press('Escape');
  await expect(historyMenu(page)).toBeHidden();
}

// The card at the top of Log while a past workout is added or edited (PastWorkoutHeader.jsx).
export async function expectEditingPastWorkout(page: Page) {
  await expect(page.getByRole('heading', { name: /^Editing / })).toBeVisible();
}

export function dateAndTime(page: Page) {
  return page.getByRole('dialog', { name: 'Date and time' });
}

// Opens the edited workout's Date and time sheet.
export async function openDateAndTime(page: Page) {
  await page.getByRole('button', { name: /^Change date and time/ }).click();
  await expect(dateAndTime(page)).toBeVisible();
  return dateAndTime(page);
}

// Saves the open sheet and returns the server's answer.
export async function saveDateAndTime(page: Page) {
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && /\/api\/sessions\/\d+$/.test(r.url()),
  );
  await dateAndTime(page).getByRole('button', { name: 'Save' }).click();
  return saved;
}
