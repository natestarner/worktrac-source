import { test, expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, pickExercise, tapLogSet } from './support/exercises';
import { goHardOffline, goOnline } from './support/offline';
import { dateAndTime, expectEditingPastWorkout, openDateAndTime, openLogPastWorkout, pickWorkoutDay, saveDateAndTime, showWholePastWorkout } from './support/history';

// A past workout's Date and time sheet (PastSessionTimes.jsx). End changes only when a finished
// workout ended; the calendar and Start move the whole workout and keep its length. Nothing is saved
// until Save, and it is online-only.

// A date a few days back: inside Free's 90-day window, so History
// shows it without a plan change, and safely in the past at any hour the suite runs.
function daysAgo(days: number) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function startPastWorkout(page: Page, date: string, time: string) {
  await page.getByRole('link', { name: 'History' }).click();
  await openLogPastWorkout(page);
  const modal = page.getByRole('dialog');
  await pickWorkoutDay(modal, date);
  await modal.locator('input[type="time"]').fill(time);
  await modal.getByRole('button', { name: 'Start adding sets' }).click();
  await expectEditingPastWorkout(page);
  await pickExercise(page, 'Barbell Bench Press');
  await tapLogSet(page);
  await dismissPrCelebration(page);
  await expect(page.getByText('Set 1')).toBeVisible();
}

const endField = (page: Page) => page.getByLabel('End time', { exact: true });
const when = (page: Page, text: RegExp) => page.getByRole('button', { name: text });

// Duet, 2026-12-25: with the calendar always open, Save sat below the end of a phone's screen, and at
// 320px the times lost their PM.
test('Save and whole times stay on the screen at every size', async ({ page, request }) => {
  await registerHousehold(page, request, 'Jamie');
  await startPastWorkout(page, daysAgo(3), '12:30');
  const fits = async () => {
    const height = page.viewportSize()!.height;
    // Polled: the sheet slides up as it opens.
    await expect.poll(async () => {
      const save = (await dateAndTime(page).getByRole('button', { name: 'Save' }).boundingBox())!;
      return save.y + save.height;
    }).toBeLessThanOrEqual(height);
    return dateAndTime(page).evaluate((panel) => panel.scrollHeight - panel.clientHeight);
  };
  for (const size of [{ width: 390, height: 534 }, { width: 395, height: 689 }, { width: 320, height: 568 }, { width: 1280, height: 689 }]) {
    await page.setViewportSize(size);
    const sheet = await openDateAndTime(page);
    expect(await fits(), `${size.width}x${size.height}`).toBeLessThanOrEqual(0);
    const time = sheet.getByLabel('Start time', { exact: true });
    expect(await time.evaluate((el) => el.scrollWidth <= el.clientWidth), 'time in full').toBe(true);

    await endField(page).fill('12:00');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet.getByRole('alert')).toBeVisible();
    expect(await fits(), `${size.width}x${size.height} with a problem`).toBeLessThanOrEqual(0);

    // The calendar may scroll on the shortest screens, under a Save that stays put.
    await sheet.getByRole('button', { name: /^Day/ }).click();
    await expect(sheet.getByRole('grid')).toBeVisible();
    await fits();
    await sheet.getByRole('button', { name: 'Close' }).click();
  }
});

test('an exercise open in the editor keeps Log set on a phone’s screen', async ({ page, request }) => {
  await page.setViewportSize({ width: 395, height: 689 });
  await registerHousehold(page, request, 'Jamie');
  await startPastWorkout(page, daysAgo(3), '18:00');
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByRole('button', { name: /^Add set to/ })).toBeInViewport({ ratio: 1 });
});

test.describe('A past workout’s times', () => {
  test('End gives a workout its length, Start moves it whole, and History shows both', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await startPastWorkout(page, daysAgo(3), '18:00');
    await showWholePastWorkout(page);
    await expect(page.getByText('no end time')).toBeVisible();

    // A past workout starts with no length: End is empty.
    await openDateAndTime(page);
    await expect(endField(page)).toHaveValue('');
    await endField(page).fill('19:10');
    expect((await saveDateAndTime(page)).status()).toBe(200);
    await expect(dateAndTime(page)).toBeHidden();
    await expect(when(page, /6:00–7:10\sPM/)).toBeVisible();

    // Start moves the whole workout and keeps its 70 minutes, shown before it is saved.
    await openDateAndTime(page);
    await page.getByLabel('Start time', { exact: true }).fill('17:00');
    await expect(endField(page)).toHaveValue('18:10');
    expect((await saveDateAndTime(page)).status()).toBe(200);
    await expect(when(page, /5:00–6:10\sPM/)).toBeVisible();

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page).toHaveURL(/\/app\/history/);
    await expect(page.getByText(/5:00–6:10\sPM/)).toBeVisible();
  });

  test('an end earlier than the start is the next day', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await startPastWorkout(page, daysAgo(3), '23:30');

    await openDateAndTime(page);
    await endField(page).fill('00:40');
    await expect(page.getByText('· next day')).toBeVisible();
    expect((await saveDateAndTime(page)).status()).toBe(200);

    await page.getByRole('button', { name: 'Done' }).click();
    // History names both days for a workout that crossed midnight (HistoryTab#sessionHeaderLabel).
    await expect(page.getByText(/11:30\sPM – .*12:40\sAM/)).toBeVisible();
  });

  test('offline, the sheet says it needs a connection and keeps what was typed', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await startPastWorkout(page, daysAgo(3), '18:00');
    await openDateAndTime(page);
    await endField(page).fill('19:00');

    await goHardOffline(page);
    await expect(dateAndTime(page).getByText('Changing a workout’s time needs a connection.')).toBeVisible();
    await expect(dateAndTime(page).getByRole('button', { name: 'Save' })).toBeDisabled();

    await goOnline(page);
    await expect(endField(page)).toHaveValue('19:00');
    expect((await saveDateAndTime(page)).status()).toBe(200);
  });

  test('a time a workout cannot have is explained in the sheet, and nothing is saved', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await startPastWorkout(page, daysAgo(3), '18:00');
    const patches: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'PATCH' && /\/api\/sessions\/\d+$/.test(r.url())) patches.push(r.url());
    });

    await openDateAndTime(page);
    await page.getByLabel('Start time', { exact: true }).fill('');
    await dateAndTime(page).getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Enter a start time.')).toBeVisible();
    await expect(dateAndTime(page)).toBeVisible();
    expect(patches).toEqual([]);
  });

  test('a workout still in progress has no End to change, and no Delete', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await pickExercise(page, 'Barbell Bench Press');
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1')).toBeVisible();

    await page.getByRole('link', { name: 'History' }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
    await showWholePastWorkout(page);
    await expect(page.getByRole('button', { name: 'Delete workout' })).toHaveCount(0);

    await openDateAndTime(page);
    await expect(page.getByLabel('Start time', { exact: true })).toBeVisible();
    await expect(endField(page)).toHaveCount(0);
  });
});
