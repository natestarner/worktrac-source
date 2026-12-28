import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, logSetAt, pickExercise, searchTrigger } from './support/exercises';
import { API_ONLY, failNetwork, holdNetwork } from './support/faults';
import { waitForOutboxDrain, waitForQueryCachePersist } from './support/offline';

// A tap on a set's number while the set is still "Saving…" (Nate, 2026-12-28, with lower's server waking up). It did
// nothing: the number was switched off until the first attempt gave up, 15 seconds later. parity-warmup.spec.ts has the
// four connectivity modes; none of them holds a set in that first attempt, which is what a sleeping server does.

const LIFT = 'Barbell Bench Press';
const LIVE_SET = /\/api\/people\/\d+\/live-sets$/;

const row = (page: Page, numbers: string) =>
  page.locator('.log-sets-list > div').filter({ has: page.getByText(numbers, { exact: true }) });
// At once: a click left to wait would sit out the app's own 15 second limit, after which the number always worked.
const tapNumber = (page: Page, numbers: string) =>
  row(page, numbers).getByRole('button', { name: 'Warm-up' }).click({ timeout: 5_000 });

// The server's own answer, so nothing this device holds can stand in for it. A set logged twice shows here too.
async function setsOnServer(page: Page, request: APIRequestContext) {
  const { apiUrl } = await (await request.get('/config.json')).json();
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const headers = { Authorization: `Bearer ${token}` };
  const me = await (await request.get(`${apiUrl}/api/auth/me`, { headers })).json();
  const history = await (await request.get(`${apiUrl}/api/people/${me.people[0].id}/history`, { headers })).json();
  type Entry = { sets: { weight: number; reps: number; warmup?: boolean | null }[] };
  return history
    .flatMap((workout: { entries: Entry[] }) => workout.entries)
    .flatMap((entry: Entry) => entry.sets)
    .map((s: Entry['sets'][number]) => `${s.weight}x${s.reps}${s.warmup ? ' W' : ''}`)
    .sort();
}

test('a set still saving becomes a warm-up on the tap, and stays one once it has saved', async ({ page, request }) => {
  await registerHousehold(page, request, 'Odette');
  await pickExercise(page, LIFT);

  // The first set of a workout, which has no workout to be listed under until it saves.
  const first = await holdNetwork(page, LIVE_SET);
  await logSetAt(page, 45, 10);
  await expect.poll(() => first.held()).toBe(1);
  await expect(row(page, '45 lb × 10')).toContainText('Saving');
  await tapNumber(page, '45 lb × 10');
  await expect(row(page, '45 lb × 10')).toContainText('Warm-up set');
  await expect(row(page, '45 lb × 10')).toContainText('Saving');
  first.release();
  await waitForOutboxDrain(page);
  await expect(row(page, '45 lb × 10')).toContainText('Warm-up set');

  // One in a workout already under way, tapped three times: the last tap is what counts.
  const second = await holdNetwork(page, LIVE_SET);
  await logSetAt(page, 95, 5);
  await expect.poll(() => second.held()).toBe(1);
  for (const now of ['Warm-up set', 'Set 1', 'Warm-up set']) {
    await tapNumber(page, '95 lb × 5');
    await expect(row(page, '95 lb × 5')).toContainText(now);
  }
  second.release();
  await logSetAt(page, 135, 5);
  await waitForOutboxDrain(page);
  await expect(row(page, '95 lb × 5')).toContainText('Warm-up set');
  await expect(row(page, '135 lb × 5')).toContainText('Set 1');
  await expect.poll(() => setsOnServer(page, request)).toEqual(['135x5', '45x10 W', '95x5 W']);
});

test('the mark survives Huddle closing before the save is answered', async ({ page, request }) => {
  await registerHousehold(page, request, 'Odette');
  await pickExercise(page, LIFT);
  // The library has to be on the phone to open the exercise again with no answer from the server.
  await waitForQueryCachePersist(page, LIFT);

  // The set reaches the server and the answer never comes back, so it is sent again after the reload.
  let reached = false;
  await page.route(LIVE_SET, async (route) => {
    await route.fetch();
    reached = true;
  });
  await logSetAt(page, 45, 10);
  await expect.poll(() => reached).toBe(true);
  await expect(row(page, '45 lb × 10')).toContainText('Saving');
  await tapNumber(page, '45 lb × 10');
  await expect(row(page, '45 lb × 10')).toContainText('Warm-up set');

  // Opened again with the server still not answering: the W is there from what the phone kept.
  await page.unroute(LIVE_SET);
  const dead = await failNetwork(page, API_ONLY);
  await page.reload();
  const list = page.locator('.log-sets-list');
  await expect(searchTrigger(page).or(list).first()).toBeVisible();
  if (!(await list.isVisible())) await pickExercise(page, LIFT);
  await expect(row(page, '45 lb × 10')).toContainText('Warm-up set');

  dead.stop();
  await dismissPrCelebration(page);
  await waitForOutboxDrain(page, 45_000);
  await expect(row(page, '45 lb × 10')).toHaveCount(1);
  await expect(row(page, '45 lb × 10')).toContainText('Warm-up set');
  await expect.poll(() => setsOnServer(page, request)).toEqual(['45x10 W']);
});
