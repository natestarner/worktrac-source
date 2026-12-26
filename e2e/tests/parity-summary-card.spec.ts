import { APIRequestContext, Page, expect, test } from '@playwright/test';
import { registerHousehold, setBillingPlan } from './support/auth';
import { pickExercise } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// A ten-set workout with a long note used to fill a phone's screen and push Log set under the bottom bar.
// The summary card now stops at three rows of sets and two lines of note, each opening in place. Both are
// measured in the browser, which no unit test can do.
const EXERCISE = 'Barbell Bench Press';
const NOTE = 'Left knee felt tight from the second set on. Drop the weight next time and stop two reps short. '.repeat(6).trim();

test.use({ viewport: { width: 390, height: 844 } });

async function seedTenSets(page: Page, request: APIRequestContext) {
  const { apiUrl } = await (await request.get('/config.json')).json();
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const headers = { Authorization: `Bearer ${token}` };
  const personId = (await (await request.get(`${apiUrl}/api/people`, { headers })).json())[0].id;
  const day = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const rows = Array.from({ length: 10 }, (_, i) => `${EXERCISE},${day},12:0${i}:00,${132.5 + i * 5},lb,${12 - (i % 5)},${i === 0 ? `"${NOTE}"` : ''}`);
  const imported = await request.post(`${apiUrl}/api/people/${personId}/import`, {
    headers,
    data: { csv: `Exercise,Date,Time,Weight,Unit,Reps,Session Note\n${rows.join('\n')}\n`, filename: 'ten.csv' },
  });
  expect(imported.ok(), await imported.text()).toBe(true);
}

const card = (page: Page) => page.locator('.summary-card-frame');

forEachConnectivityMode<Record<string, never>>('ten sets and a long note leave room for Log set', {
  setup: async (page, request) => {
    const email = await registerHousehold(page, request, 'Notes');
    await setBillingPlan(request, email, 'PLUS'); // import is a Plus feature
    await seedTenSets(page, request);
    // Imported behind the app's back: History (what every degraded mode reads) must hold it first.
    await page.reload();
    await page.getByRole('link', { name: 'History' }).click();
    await expect(page.getByText('132.5lb×12').first()).toBeVisible();
    return {};
  },
  navigate: (page) => pickExercise(page, EXERCISE),
  act: async (page) => {
    await expect(card(page)).toBeVisible();
  },
  assert: async (page) => {
    const more = card(page).getByRole('button', { name: /^\+\d+ more sets$/ });
    const readNote = card(page).getByRole('button', { name: 'More: note from last time' });
    await expect(more).toBeVisible();
    await expect(readNote).toBeVisible();
    await expect(card(page).getByText('177.5lb×8')).toBeHidden();
    // The whole button, above the bar at the bottom.
    const logSet = page.getByRole('button', { name: /^Log set/ });
    const bar = await page.locator('.tabs-nav-bar').boundingBox();
    const button = await logSet.boundingBox();
    expect(button!.y + button!.height).toBeLessThan(bar!.y);

    const closed = (await card(page).boundingBox())!.height;
    await more.click();
    await expect(card(page).getByText('177.5lb×8')).toBeVisible();
    await readNote.click();
    const text = card(page).locator('.summary-note-text');
    expect(await text.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);

    await card(page).getByRole('button', { name: 'Less: sets' }).click();
    await card(page).getByRole('button', { name: 'Less: note from last time' }).click();
    await expect(card(page).getByText('177.5lb×8')).toBeHidden();
    expect((await card(page).boundingBox())!.height).toBe(closed);
  },
});
