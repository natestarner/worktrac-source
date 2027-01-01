import { APIRequestContext, Page, expect } from '@playwright/test';
import { registerHousehold, setBillingPlan } from './support/auth';
import { logSetAt, logSetButton, pickExercise, searchTrigger } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { activityCard, activityTotal, exerciseRecord, openExerciseTrends, openTrends } from './support/trends';

// Everything on Trends and on an exercise's page is worked out on the device from History, the set just logged
// included: the total and what it is compared with, "Worth a look", the note on the line, the records and the best
// at each rep count, and the way into History and back. One path, whatever the connection.

const EXERCISE = 'Barbell Bench Press';
const NOTE = 'Felt easy, go up next time.';

// Half a year of the same bench, twice a week, level for the last sixteen weeks: long enough that the 12 weeks before
// these can be compared with.
async function seedWeeks(page: Page, request: APIRequestContext) {
  const { apiUrl } = await (await request.get('/config.json')).json();
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const headers = { Authorization: `Bearer ${token}` };
  const personId = (await (await request.get(`${apiUrl}/api/people`, { headers })).json())[0].id;
  const rows: string[] = [];
  for (let ago = 181; ago >= 1; ago -= 4) {
    const day = new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10);
    const top = ago > 113 ? 155 : 185;
    rows.push(`${EXERCISE},${day},12:00:00,${top},lb,5,${ago === 1 ? `"${NOTE}"` : ''}`, `${EXERCISE},${day},12:05:00,135,lb,8,`);
  }
  const imported = await request.post(`${apiUrl}/api/people/${personId}/import`, {
    headers,
    data: { csv: `Exercise,Date,Time,Weight,Unit,Reps,Session Note\n${rows.join('\n')}\n`, filename: 'weeks.csv' },
  });
  expect(imported.ok(), await imported.text()).toBe(true);
}

async function expectTrendsAndItsPages(page: Page) {
  await openTrends(page);
  await expect(activityCard(page).getByText(/than the 12 weeks before|Same as the 12 weeks before/)).toBeVisible();
  await expect(page.getByTestId('activity-before')).toBeVisible();
  await expect(page.getByTestId('worth-a-look')).toContainText(`${EXERCISE} has been level for 16 weeks`);

  await openExerciseTrends(page, EXERCISE);
  await expect(page.getByTestId('exercise-figure')).toHaveText('200 lb est. 1RM');
  await expect(exerciseRecord(page, 'Best est. 1RM')).toContainText('185 lb × 5');
  // 200 x 1, just logged, is the third rep count: without it the row would not be here.
  await expect(page.getByTestId('rep-bests').getByRole('listitem')).toHaveText([/^1 rep 200/, /^5 reps 185/, /^8 reps 135/]);

  const line = page.getByRole('slider', { name: 'Workout on the chart' });
  await line.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('exercise-progress')).toContainText(NOTE);

  await page.getByTestId('exercise-progress').getByRole('button', { name: /See workout$/ }).click();
  await expect(page).toHaveURL(/\/app\/history/);
  await expect(page.locator('#main-content')).toContainText(NOTE);
  await page.getByRole('button', { name: `← Back to ${EXERCISE}` }).click();
  // Back on the workout that was picked, not the latest.
  await expect(page.getByTestId('exercise-progress')).toContainText(NOTE);
}

forEachConnectivityMode<string>('Trends and an exercise’s page read the same in any mode', {
  setup: async (page, request) => {
    const email = await registerHousehold(page, request, 'Imogen');
    await setBillingPlan(request, email, 'PLUS'); // import is a Plus feature, and Free would hold only 90 days
    await seedWeeks(page, request);
    // Imported behind the app's back: History must hold it before any mode cuts the network.
    await page.reload();
    await openTrends(page);
    // It counts up to its number, so that is read once it stands still: on a day with 21, "20" goes by first.
    let total = '';
    await expect(async () => {
      const was = total;
      total = await activityTotal(page).innerText();
      expect(total).toMatch(/^2\d\s+workouts$/);
      expect(total).toBe(was);
    }).toPass({ intervals: [500] });
    await page.waitForLoadState('networkidle');
    return total;
  },
  navigate: async (page) => {
    const picker = searchTrigger(page);
    await expect(picker.or(logSetButton(page)).first()).toBeVisible();
    if (await picker.isVisible()) await pickExercise(page, EXERCISE);
  },
  // The heaviest yet, so a record, but no better an estimate than 185 x 5: the lift stays level.
  act: (page) => logSetAt(page, 200, 1),
  assert: async (page, before) => {
    await openTrends(page);
    await expect(activityTotal(page)).toHaveText(`${parseInt(before, 10) + 1} workouts`);
    await expectTrendsAndItsPages(page);
  },
  afterReconnect: async (page) => {
    await page.reload();
    await expectTrendsAndItsPages(page);
  },
});
