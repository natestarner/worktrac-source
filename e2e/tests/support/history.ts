import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';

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
  await expect(pastWorkout(page)).toBeVisible();
}

export function pastWorkout(page: Page) {
  return page.locator('.past-workout');
}

export async function showWholePastWorkout(page: Page) {
  const back = page.getByRole('button', { name: '← Log' });
  if (await back.isVisible()) await back.click();
  await expect(pastWorkout(page).getByText(/^(Past workout|Workout in progress)$/)).toBeVisible();
}

export function dateAndTime(page: Page) {
  return page.getByRole('dialog', { name: 'Date and time' });
}

// Picks the day ("2026-01-15") in a sheet that asks when a workout was (WorkoutWhen.jsx): Day opens the
// calendar, this pages back to the month and taps the day, which closes it.
export async function pickWorkoutDay(sheet: Locator, iso: string) {
  const [year, month, day] = iso.split('-').map(Number);
  const name = new Date(year, month - 1, day).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const calendar = sheet.getByRole('grid');
  if (!(await calendar.isVisible())) await sheet.getByRole('button', { name: /^Day/ }).click();
  await expect(calendar).toBeVisible();
  const target = calendar.getByRole('button', { name: new RegExp(`${name}\\b`) });
  for (let back = 0; back < 24 && !(await target.isVisible()); back += 1) {
    await sheet.getByRole('button', { name: 'Previous month' }).click();
  }
  await target.click();
  await expect(calendar).toBeHidden();
}

// Opens the edited workout's Date and time sheet. With an exercise open the card is only its day and
// Done, so this goes back to the Log page first.
export async function openDateAndTime(page: Page) {
  await showWholePastWorkout(page);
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

// Four earlier workouts of an exercise, a week apart: enough for its page on Trends to offer "All N workouts"
// under the three it lists. Reloads, so the app holds them.
export async function seedEarlierWorkouts(page: Page, request: APIRequestContext, exercise: string) {
  const { apiUrl } = await (await request.get('/config.json')).json();
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const headers = { Authorization: `Bearer ${token}` };
  const personId = (await (await request.get(`${apiUrl}/api/people`, { headers })).json())[0].id;
  const rows = [7, 14, 21, 28].map((ago) => {
    const day = new Date(Date.now() - ago * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return `${exercise},${day},12:00:00,45,lb,5`;
  });
  const imported = await request.post(`${apiUrl}/api/people/${personId}/import`, {
    headers,
    data: { csv: `Exercise,Date,Time,Weight,Unit,Reps\n${rows.join('\n')}\n`, filename: 'earlier.csv' },
  });
  expect(imported.ok()).toBe(true);
  await page.reload();
}

export const allWorkouts = (page: Page) => page.getByRole('button', { name: /^All \d+ (workouts|from the last)/ });
