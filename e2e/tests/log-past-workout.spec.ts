import { test, expect } from '@playwright/test';
import { registerHousehold, setBillingPlan } from './support/auth';
import { dismissPrCelebration, pickExercise, tapLogSet, searchTrigger } from './support/exercises';
import { expectEditingPastWorkout, openDateAndTime, openLogPastWorkout, saveDateAndTime } from './support/history';

// Full "Log a past workout" round trip: create a retroactive session, add and remove
// sets into it without triggering the live rest timer, change its date from the card at the top,
// then Done back to History and confirm it landed correctly.
test.describe('Log a past workout', () => {
  test('create a retroactive session, edit its sets and date, and see it in History', async ({ page, request }) => {
    // Plus, because the retroactive date below is months back -- outside the Free tier's 90-day
    // window, which would correctly hide the session this spec then asserts is in History. The
    // round trip is what is being tested, not the window.
    //
    // The Free side of that combination used to be an unhandled product gap (complete the flow,
    // land on History, be told "No workouts logged yet"). It is now handled and covered by
    // free-window-notice.spec.ts: the modal warns before the date is accepted, and History
    // explains itself afterwards. So this line is a deliberate choice of subject, not a
    // workaround -- keep it, or this spec starts testing the window instead of the round trip.
    const email = await registerHousehold(page, request, 'Jamie');
    await setBillingPlan(request, email, 'PLUS');
    await page.reload();

    await page.getByRole('link', { name: 'History' }).click();
    await openLogPastWorkout(page);

    const modal = page.getByRole('dialog');
    await modal.locator('input[type="date"]').fill('2026-01-15');
    await modal.locator('input[type="time"]').fill('09:00');
    await modal.getByRole('button', { name: 'Start adding sets' }).click();

    await expect(page).toHaveURL(/\/app\/log/);
    await expect(page.getByRole('heading', { name: 'Editing Thursday, Jan 15' })).toBeVisible();

    // Log two sets into the retroactive session (picker is empty for a new person -- search).
    await pickExercise(page, 'Barbell Bench Press');
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1')).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 2')).toBeVisible();

    // Sets added while editing a past session must never start the live rest timer -- and the
    // session bar stays away entirely, because editing a past session is an editor, not a live
    // session.
    await expect(page.getByRole('img', { name: /^Rest [0-9]/ })).toHaveCount(0);
    await expect(page.getByText(/Session in progress/)).toHaveCount(0);

    // The day is said again at the button that writes to it: the card at the top has scrolled away.
    await expect(page.getByText('Goes into Thursday, Jan 15')).toBeVisible();

    // Remove the newest set (rows render newest-first, so the first "Delete" link in DOM
    // order belongs to Set 2's row). Two "Delete" buttons exist before the confirm dialog
    // opens (one per row), so `.first()` disambiguates; the dialog's own "Delete" button
    // is scoped separately below once it's the only one on screen.
    await page.getByRole('button', { name: 'Delete', exact: true }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Set 2')).toHaveCount(0);
    await expect(page.getByText('Set 1')).toBeVisible();

    // Change its date from the card at the top (a second, independent path from the dialog above).
    const sheet = await openDateAndTime(page);
    await sheet.getByRole('grid').getByRole('button', { name: /January 16/ }).click();
    expect((await saveDateAndTime(page)).status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'Editing Friday, Jan 16' })).toBeVisible();

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page).toHaveURL(/\/app\/history/);

    await expect(page.getByText('Jan 16')).toBeVisible();
    await expect(page.getByText('Barbell Bench Press')).toBeVisible();

    // …and once Done, Log is today's again. Wait for the tab's own content first, or the zero count
    // passes before it renders.
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Log set' }).or(searchTrigger(page)),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Editing / })).toHaveCount(0);
  });

  test('a workout logged by mistake can be deleted', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await pickExercise(page, 'Barbell Bench Press');
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1')).toBeVisible();

    await page.getByRole('link', { name: 'History' }).click();
    await openLogPastWorkout(page);
    const modal = page.getByRole('dialog');
    await modal.locator('input[type="date"]').fill(yesterday());
    await modal.getByRole('button', { name: 'Start adding sets' }).click();
    await expectEditingPastWorkout(page);
    await pickExercise(page, 'Barbell Back Squat');
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1')).toBeVisible();

    await page.getByRole('button', { name: 'Delete workout' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete this workout?' });
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click();

    // Only that workout: today's is still there, online and after a fresh read.
    await expect(page).toHaveURL(/\/app\/history/);
    await expect(page.getByText('Barbell Bench Press')).toBeVisible();
    await expect(page.getByText('Barbell Back Squat')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Barbell Bench Press')).toBeVisible();
    await expect(page.getByText('Barbell Back Squat')).toHaveCount(0);
  });

  // Left open, the next set meant for today went into the old workout (Duet, 2026-12-25).
  test('leaving Log closes the past workout', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await page.getByRole('link', { name: 'History' }).click();
    await openLogPastWorkout(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Start adding sets' }).click();
    await expectEditingPastWorkout(page);

    await page.getByRole('link', { name: 'Trends' }).click();
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await expect(searchTrigger(page)).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Editing / })).toHaveCount(0);
  });

  test('a day that has not happened yet is refused before anything is made', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await page.getByRole('link', { name: 'History' }).click();
    await openLogPastWorkout(page);
    const modal = page.getByRole('dialog');
    await modal.locator('input[type="date"]').fill('2099-01-01');
    await expect(modal.getByText('A workout can’t start in the future.')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Start adding sets' })).toBeDisabled();
  });
});

function yesterday() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
