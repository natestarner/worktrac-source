import { test, expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, pickExercise, tapLogSet } from './support/exercises';
import { goHardOffline, goOnline } from './support/offline';
import { historyAction } from './support/history';

// The past-session frame's Date / Start / End (PastSessionTimes.jsx). End changes only when a
// finished workout ended; Date and Start move the whole workout and keep its length. Online-only
// (a gated write), so offline the change is refused and the field goes back to the saved time.

// A date a few days back, as an <input type="date"> value: inside Free's 90-day window, so History
// shows it without a plan change, and safely in the past at any hour the suite runs.
function daysAgo(days: number) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function startPastWorkout(page: Page, date: string, time: string) {
  await page.getByRole('link', { name: 'History' }).click();
  await (await historyAction(page, 'Log a past workout')).click();
  const modal = page.getByRole('dialog');
  await modal.locator('input[type="date"]').fill(date);
  await modal.locator('input[type="time"]').fill(time);
  await modal.getByRole('button', { name: 'Start adding sets' }).click();
  await expect(page.getByText('Adding/editing past session')).toBeVisible();
  await pickExercise(page, 'Barbell Bench Press');
  await tapLogSet(page);
  await dismissPrCelebration(page);
  await expect(page.getByText('Set 1')).toBeVisible();
}

const endField = (page: Page) => page.getByLabel('Session end time');

// Saved = the server answered: the field shows the server's workout again (no draft) and the PATCH
// has come back. Waiting on the response, not the field, since the field shows the typed value
// while it saves.
async function setEnd(page: Page, time: string) {
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && /\/api\/sessions\/\d+$/.test(r.url()),
  );
  await endField(page).fill(time);
  await endField(page).press('Enter');
  return saved;
}

test.describe('A past workout’s times', () => {
  test('End gives a workout its length, Start moves it whole, and History shows both', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await startPastWorkout(page, daysAgo(3), '18:00');

    // A past workout starts with no length: End is empty.
    await expect(endField(page)).toHaveValue('');

    expect((await setEnd(page, '19:10')).status()).toBe(200);
    await expect(endField(page)).toHaveValue('19:10');

    // Start moves the whole workout and keeps its 70 minutes.
    const moved = page.waitForResponse((r) => r.request().method() === 'PATCH' && /\/api\/sessions\/\d+$/.test(r.url()));
    // It saves when the field is left (Enter), never on each keystroke.
    await page.getByLabel('Session time').fill('17:00');
    await page.getByLabel('Session time').press('Enter');
    expect((await moved).status()).toBe(200);
    await expect(endField(page)).toHaveValue('18:10');

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page).toHaveURL(/\/app\/history/);
    await expect(page.getByText(/5:00\sPM–6:10\sPM/)).toBeVisible();
  });

  test('an end earlier than the start is the next day', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await startPastWorkout(page, daysAgo(3), '23:30');

    expect((await setEnd(page, '00:40')).status()).toBe(200);
    await expect(page.getByText('· next day')).toBeVisible();

    await page.getByRole('button', { name: 'Done' }).click();
    // History names both days for a workout that crossed midnight (HistoryTab#sessionHeaderLabel).
    await expect(page.getByText(/11:30\sPM – .*12:40\sAM/)).toBeVisible();
  });

  test('offline, changing the end is refused and the saved end stays', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await startPastWorkout(page, daysAgo(3), '18:00');
    expect((await setEnd(page, '19:00')).status()).toBe(200);

    await goHardOffline(page);
    await endField(page).fill('20:00');
    await endField(page).press('Enter');

    await expect(page.getByText("Changing a workout's time needs a connection.", { exact: true })).toBeVisible();
    await expect(endField(page)).toHaveValue('19:00');

    await goOnline(page);
  });

  test('a time a workout cannot have is explained under the field, and nothing is saved', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await startPastWorkout(page, daysAgo(3), '18:00');
    const patches: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'PATCH' && /\/api\/sessions\/\d+$/.test(r.url())) patches.push(r.url());
    });

    // Tomorrow is in the future: refused before it is sent, and the editor stays open (Duet, Dec 18:
    // it used to close on Done and show an error for a field that was no longer there).
    await page.getByLabel('Session date').fill(daysAgo(-1));
    await page.getByLabel('Session date').press('Enter');
    await expect(page.getByText("A workout can't start in the future.", { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByText('Adding/editing past session')).toBeVisible();
    await expect(page.getByText("A workout can't start in the future.", { exact: true })).toBeVisible();
    expect(patches).toEqual([]);
  });

  test('a workout still in progress has no End to change', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await pickExercise(page, 'Barbell Bench Press');
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1')).toBeVisible();

    await page.getByRole('link', { name: 'History' }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
    await expect(page.getByText('Adding/editing past session')).toBeVisible();

    await expect(page.getByLabel('Session time')).toBeVisible();
    await expect(endField(page)).toHaveCount(0);
  });
});
