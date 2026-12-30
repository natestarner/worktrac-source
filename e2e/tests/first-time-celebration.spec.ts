import { expect, Page, Request, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { backToPicker, dismissPrCelebration, intoNextWorkout, pickExercise, prCelebration, setStepperPair } from './support/exercises';
import { API_ONLY } from './support/faults';
import { forEachConnectivityMode } from './support/parity';
import { addPerson } from './support/people';
import { openLogPastWorkout, pickWorkoutDay } from './support/history';

// THE FIRST WORKOUT IS QUIET (Nate, 2026-12-27). A walk-through as a brand-new person popped the full-screen
// "New PR!" on 5 of their first 6 sets, when nothing had been beaten yet. So a person's very first set gets one
// card, which also says why nothing else will celebrate today, and an exercise's first workout raises none, in any
// week: a line above Log set says "Best so far today" instead. From its next workout on, every record is a full
// "New PR!".
//
// Nate's hard rule is that an actual PR is NEVER missed, so quiet needs the server to have confirmed "never logged
// before this workout" (prDetection.js). The server reads full history even on Free; the device does not.
// Unconfirmed -- offline, lie-fi -- a set gets the full "New PR!", as it always did. That divergence is on the
// register in .claude/rules/resilience.md; the parity block below pins what must NOT diverge.

const BENCH = 'Barbell Bench Press';
const NEW_PR = 'New PR!';
const QUIET_MS = 400;

// Opens the exercise and waits until every answer is in: its summary, and the person's History. Quiet needs both,
// and a set logged before them gets "New PR!", or no card for a first set -- correct, but not what these tests are
// about. A real person takes longer than a round trip to set the weight. Not one request by its address: the last
// exercise's summary, read again after its set, looks the same (it was taken for this one's on a slow server).
const reading = new WeakMap<Page, { open: Set<Request>; last: number }>();

test.beforeEach(({ page }) => {
  const state = { open: new Set<Request>(), last: Date.now() };
  reading.set(page, state);
  const done = (r: Request) => state.open.delete(r) && (state.last = Date.now());
  page.on('request', (r) => API_ONLY.test(r.url()) && state.open.add(r));
  page.on('requestfinished', done);
  page.on('requestfailed', done);
});

async function openOnceAnswered(page: Page, exercise: string) {
  const state = reading.get(page)!;
  await pickExercise(page, exercise);
  await page.waitForTimeout(QUIET_MS); // its own requests have started
  await expect.poll(() => state.open.size === 0 && Date.now() - state.last >= QUIET_MS, { timeout: 30_000 }).toBe(true);
}

async function logAt(page: Page, weight: number, reps: number) {
  await setStepperPair(page, weight, reps);
  await page.getByRole('button', { name: /^(Log set|Add set to)/ }).click();
}

const setRow = (page: Page, n: number) => page.getByText(new RegExp(`^Set ${n}$`));

test.describe('First-time celebration', () => {
  test('one card on the very first set, a quiet first workout, then full records', { tag: '@critical' }, async ({ page, request }) => {
    await registerHousehold(page, request, 'Rowan');
    await openOnceAnswered(page, BENCH);
    await logAt(page, 135, 8);

    const first = page.getByRole('dialog', { name: 'Your first set in Huddle!' });
    await expect(first).toBeVisible();
    await expect(first).toContainText('135 lb × 8');
    await expect(first).toContainText(BENCH);
    await expect(first).toContainText('Today sets your starting marks. Beat one next time, and you’ll get the confetti.');
    await expect(first).not.toContainText('Est. 1RM'); // a starting mark claims no record
    await first.getByRole('button', { name: 'Nice' }).click();
    await expect(first).toBeHidden();

    // The same workout: beating it is said in the line above Log set, with no card.
    await logAt(page, 155, 6);
    await expect(setRow(page, 2)).toBeVisible();
    await expect(page.getByText('Best so far today')).toBeVisible();
    await expect(prCelebration(page)).toHaveCount(0);

    // Another exercise's first set is quiet too: the one card was for the person.
    await backToPicker(page);
    await openOnceAnswered(page, 'Barbell Overhead Press');
    await logAt(page, 65, 8);
    await expect(setRow(page, 1)).toBeVisible();
    await expect(prCelebration(page)).toHaveCount(0);

    // The next workout: a real record, celebrated in full.
    await intoNextWorkout(page, 'Barbell Overhead Press', '65lb×8');
    await logAt(page, 75, 8);
    await expect(page.getByText(NEW_PR)).toBeVisible();
    await expect(prCelebration(page)).toContainText('Top weight');
  });

  test("names the person in a household of two: \"Sam's first set\"", async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');
    await addPerson(page, 'Sam');
    await page.locator('.person-pill-scroll').getByRole('button', { name: /Sam/ }).click();
    await openOnceAnswered(page, 'Plank');

    await page.getByRole('button', { name: /^(Log set|Add set to)/ }).click();

    const first = page.getByRole('dialog', { name: 'Sam’s first set in Huddle!' });
    await expect(first).toBeVisible();
    await expect(first).toContainText('Today sets Sam’s starting marks.');
    await first.click({ force: true }); // a tap anywhere dismisses, as on every celebration
    await expect(first).toBeHidden();
  });

  // ⚠️ THE CASE THE SAFETY RULE EXISTS FOR. A Free household's device holds 90 days of History, so
  // a bench press logged 200 days ago is invisible to it -- but not to the server's summary. That is
  // a second workout, never a "first": the set that does not beat it raises nothing, and the set
  // that does is a full "New PR!". Deliberately Free (no setBillingPlan): the clamp is the subject.
  test('an exercise last logged outside the Free window is never called a first', async ({ page, request }) => {
    await registerHousehold(page, request, 'Wren');

    const d = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000);
    const outOfWindow = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await page.getByRole('link', { name: 'History' }).click();
    await openLogPastWorkout(page);
    const modal = page.getByRole('dialog');
    await pickWorkoutDay(modal, outOfWindow);
    await modal.locator('input[type="time"]').fill('09:00');
    await modal.getByRole('button', { name: 'Start adding sets' }).click();
    await expect(page).toHaveURL(/\/app\/log/);
    await pickExercise(page, BENCH);
    await logAt(page, 135, 8);
    await expect(setRow(page, 1)).toBeVisible();
    await dismissPrCelebration(page);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page).toHaveURL(/\/app\/history/);
    // The clamp really is hiding it -- otherwise this test proves nothing about Free.
    await expect(page.getByText(/Your full history has 1 more workout\./)).toBeVisible();

    await page.getByRole('link', { name: 'Log' }).click();
    await openOnceAnswered(page, BENCH);

    await logAt(page, 125, 8);
    await expect(setRow(page, 1)).toBeVisible();
    await expect(prCelebration(page)).toHaveCount(0);

    await logAt(page, 155, 6);
    await expect(page.getByText(NEW_PR)).toBeVisible();
    await expect(page.getByRole('dialog', { name: /first/i })).toHaveCount(0);
  });
});

// What must NOT diverge across modes: a person's very first set always gets a card naming the set, and a set that
// beats it is always kept as the best, with its badge. (Which card the first set gets, and whether the second gets
// one at all, is the registered divergence, so the assertion accepts either; it never branches on the mode.)
forEachConnectivityMode<void>('a first set gets a card, and beating it is kept as the best', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Ember');
  },

  navigate: async (page) => {
    await pickExercise(page, BENCH);
  },

  act: async (page) => {
    await logAt(page, 135, 8);
  },

  assert: async (page) => {
    const card = prCelebration(page);
    await expect(card).toBeVisible();
    await expect(card).toContainText(BENCH);
    await expect(card).toContainText('135 lb × 8');
    await card.getByRole('button', { name: 'Nice' }).click();
    await expect(card).toBeHidden();

    await logAt(page, 155, 6);
    await expect(setRow(page, 2)).toBeVisible();
    await dismissPrCelebration(page);
    await expect(page.locator('.best-set', { hasText: '155 lb × 6' })).toBeVisible();
  },

  afterReconnect: async (page) => {
    await page.getByRole('link', { name: 'PRs' }).click();
    await expect(page.getByTestId('pr-row').filter({ hasText: BENCH })).toContainText('155');
  },
});
