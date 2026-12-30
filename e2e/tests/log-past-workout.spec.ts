import { test, expect } from '@playwright/test';
import { registerHousehold, setBillingPlan } from './support/auth';
import { dismissPrCelebration, logSetAt, pickExercise, tapLogSet, searchTrigger, workoutBar } from './support/exercises';
import { goHardOffline, goOnline, outboxCountText, waitForOutboxDrain } from './support/offline';
import { openAppSettingsList } from './support/appSettings';
import { addPerson } from './support/people';
import { expectEditingPastWorkout, openDateAndTime, openLogPastWorkout, pastWorkout, pickWorkoutDay, saveDateAndTime, showWholePastWorkout } from './support/history';
import { leaveAccountPages } from './support/accountPages';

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
    await pickWorkoutDay(modal, '2026-01-15');
    await modal.locator('input[type="time"]').fill('09:00');
    await modal.getByRole('button', { name: 'Start adding sets' }).click();

    await expect(page).toHaveURL(/\/app\/log/);
    await expect(page.getByRole('heading', { name: 'Thursday, Jan 15' })).toBeVisible();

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
    await expect(workoutBar(page)).toHaveCount(0);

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
    await pickWorkoutDay(sheet, '2026-01-16');
    expect((await saveDateAndTime(page)).status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'Friday, Jan 16' })).toBeVisible();

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page).toHaveURL(/\/app\/history/);

    await expect(page.getByText('Jan 16')).toBeVisible();
    await expect(page.locator('#main-content').getByText('Barbell Bench Press')).toBeVisible();

    // …and once Done, Log is today's again. Wait for the tab's own content first, or the zero count
    // passes before it renders.
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Log set' }).or(searchTrigger(page)),
    ).toBeVisible();
    await expect(pastWorkout(page)).toHaveCount(0);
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
    await pickWorkoutDay(modal, yesterday());
    await modal.getByRole('button', { name: 'Start adding sets' }).click();
    await expectEditingPastWorkout(page);
    await pickExercise(page, 'Barbell Back Squat');
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1')).toBeVisible();
    // Deleting is refused, with a message to try again, while a set is still saving.
    await waitForOutboxDrain(page);

    await showWholePastWorkout(page);
    await page.getByRole('button', { name: 'Delete workout' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete this workout?' });
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click();

    // Only that workout: today's is still there, online and after a fresh read.
    await expect(page).toHaveURL(/\/app\/history/);
    await expect(page.locator('#main-content').getByText('Barbell Bench Press')).toBeVisible();
    await expect(page.locator('#main-content').getByText('Barbell Back Squat')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#main-content').getByText('Barbell Bench Press')).toBeVisible();
    await expect(page.locator('#main-content').getByText('Barbell Back Squat')).toHaveCount(0);
  });

  // Every set still waiting to sync was listed in whichever workout was open, with a trash beside it that
  // would have deleted it from today (regression, 2026-12-26).
  test('a set logged today with no signal stays out of the past workout opened next', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await page.getByRole('link', { name: 'History' }).click();
    await openLogPastWorkout(page);
    const modal = page.getByRole('dialog');
    await pickWorkoutDay(modal, yesterday());
    await modal.getByRole('button', { name: 'Start adding sets' }).click();
    await pickExercise(page, 'Barbell Bench Press');
    await logSetAt(page, 135, 5);
    await waitForOutboxDrain(page);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('#main-content').getByText('Barbell Bench Press')).toBeVisible();

    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await pickExercise(page, 'Barbell Bench Press');
    await expect(page.locator('.log-entry-card[data-ready="true"]')).toBeVisible();
    await goHardOffline(page);
    await logSetAt(page, 155, 5);
    await expect(outboxCountText(page, 1)).toBeVisible();

    // Yesterday's workout: its own set in the list and on the exercise's page, not today's.
    await page.getByRole('link', { name: 'History' }).click();
    await page.getByRole('button', { name: /^Edit/ }).first().click();
    await expectEditingPastWorkout(page);
    const list = page.locator('.session-exercises');
    await expect(list.getByText('135lb×5')).toBeVisible();
    await expect(list.getByText('155lb×5')).toHaveCount(0);

    // Today's own list still has it.
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    const back = page.getByRole('button', { name: '← Log' });
    await expect(back.or(searchTrigger(page))).toBeVisible();
    if (await back.isVisible()) await back.click();
    await expect(list.getByText('155lb×5')).toBeVisible();
    await expect(list.getByText('135lb×5')).toHaveCount(0);
    await goOnline(page);
    await waitForOutboxDrain(page);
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
    await expect(pastWorkout(page)).toHaveCount(0);
  });

  // The same, for the ways out the tabs aren't: a reload, an account page, another person.
  test('a reload, App settings and switching person close it too', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await addPerson(page, 'Robin');
    const switchTo = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await switchTo('Jamie');
    const openEditor = async () => {
      await page.getByRole('link', { name: 'History' }).click();
      await openLogPastWorkout(page);
      const modal = page.getByRole('dialog');
      await pickWorkoutDay(modal, yesterday());
      await modal.getByRole('button', { name: 'Start adding sets' }).click();
      await expectEditingPastWorkout(page);
    };

    // On an exercise that was being added to that day: up on its own, it would take today's sets.
    await openEditor();
    await pickExercise(page, 'Barbell Bench Press');
    await page.reload();
    await expect(page).toHaveURL(/\/app\/log$/);
    await expect(searchTrigger(page)).toBeVisible();
    await expect(pastWorkout(page)).toHaveCount(0);

    await openEditor();
    await openAppSettingsList(page);
    await leaveAccountPages(page);
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await expect(searchTrigger(page)).toBeVisible();
    await expect(pastWorkout(page)).toHaveCount(0);

    await openEditor();
    await switchTo('Robin');
    await switchTo('Jamie');
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await expect(searchTrigger(page)).toBeVisible();
    await expect(pastWorkout(page)).toHaveCount(0);
  });

  // A routine is today's workout: started here, its sets went to neither place (Duet, 2026-12-25).
  test('no routine can be started while a past workout is open', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    const headers = { Authorization: `Bearer ${await page.evaluate(() => localStorage.getItem('workout-tracker-token'))}` };
    const { apiUrl } = await (await request.get('/config.json')).json();
    const [person] = await (await request.get(`${apiUrl}/api/people`, { headers })).json();
    const [exercise] = await (await request.get(`${apiUrl}/api/exercises`, { headers })).json();
    const made = await request.post(`${apiUrl}/api/people/${person.id}/routines`, {
      headers,
      data: { name: 'Push Day', exercises: [{ exerciseId: exercise.id }] },
    });
    expect(made.ok()).toBeTruthy();
    await page.reload();
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await expect(page.getByText('Start a routine')).toBeVisible();

    await page.getByRole('link', { name: 'History' }).click();
    await openLogPastWorkout(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Start adding sets' }).click();
    await expectEditingPastWorkout(page);
    await expect(searchTrigger(page)).toBeVisible();
    await expect(page.getByText('Start a routine')).toHaveCount(0);

    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await expect(page.getByText('Start a routine')).toBeVisible();
  });

  test('a time that has not happened yet is refused before anything is made', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await page.getByRole('link', { name: 'History' }).click();
    // Only on the browser's own day, so the day before the last minute of it can't be tested.
    await page.clock.setFixedTime(new Date(new Date().setHours(12, 0, 0, 0)));
    await openLogPastWorkout(page);
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Start time').fill('23:59');
    await expect(modal.getByText('A workout can’t start in the future.')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Start adding sets' })).toBeDisabled();
  });
});

function yesterday() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
