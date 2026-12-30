import { Page, expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, intoNextWorkout, logSetAt, pickExercise, prCelebration, setStepperPair, tapLogSet, workoutBar } from './support/exercises';
import { waitForOutboxDrain } from './support/offline';
import { addPerson } from './support/people';
import { call, signedIn } from './support/programs';

// How the app moves at its key moments (docs/architecture/motion.md). What each one looks like was judged by eye; these
// hold what Nate asked of all of them: never in the way of the next tap, off with Reduce Motion, and nothing left
// behind. The parity specs run through the same moments in every connectivity mode.

const BENCH = 'Barbell Bench Press';
const scrim = (page: Page) => page.locator('.celebration-scrim');
// Everything still being drawn by code, not by CSS.
const moving = (page: Page) =>
  page.evaluate(() => document.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).length);

async function aBestToBeat(page: Page, request: Parameters<typeof registerHousehold>[1]) {
  await registerHousehold(page, request, 'Mo');
  await pickExercise(page, BENCH);
  await setStepperPair(page, 135, 5);
  await tapLogSet(page);
  await dismissPrCelebration(page);
  await intoNextWorkout(page, BENCH, '135lb×5');
}

test('a new PR moves in, ends as the finished card, and Nice works while it moves', async ({ page, request }) => {
  await aBestToBeat(page, request);
  await setStepperPair(page, 155, 5);
  await tapLogSet(page);
  await expect(prCelebration(page)).toBeVisible();
  const first = await scrim(page).getAttribute('data-motion');
  expect(first).toBeTruthy();

  // It ends by itself, with the card as it is drawn: the number whole, and nothing added left on it.
  await expect.poll(() => moving(page)).toBe(0);
  await expect(page.locator('.pr-card-front .pr-card-digits')).toHaveText('180.8');
  await expect(page.locator('.pr-fx > *, .confetti-fall > *, .pr-fx-before')).toHaveCount(0);
  await page.getByRole('button', { name: 'Nice' }).click();
  await expect(scrim(page)).toHaveCount(0);

  // Heavier again: another version, closed while it is still moving.
  await setStepperPair(page, 175, 5);
  await tapLogSet(page);
  await expect(prCelebration(page)).toBeVisible();
  expect(await scrim(page).getAttribute('data-motion')).not.toBe(first);
  await page.getByRole('button', { name: 'Nice' }).click();
  await expect(scrim(page)).toHaveCount(0);
  await expect.poll(() => moving(page)).toBe(0);
});

test('with Reduce Motion a PR is the finished card at once, and a workout ends without a flight', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await aBestToBeat(page, request);
  await setStepperPair(page, 155, 5);
  await tapLogSet(page);
  await expect(prCelebration(page)).toBeVisible();
  await expect(scrim(page)).not.toHaveAttribute('data-motion');
  expect(await moving(page)).toBe(0);
  await expect(page.locator('.pr-card-front .pr-card-digits')).toHaveText('180.8');
  await expect(page.locator('.pr-card-still > span').first()).toBeVisible();
  await page.getByRole('button', { name: 'Nice' }).click();

  await workoutBar(page).getByRole('button', { name: 'End workout' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'End workout' }).click();
  await expect(page.getByRole('dialog', { name: 'End this workout?' })).toBeHidden();
  await expect(page.locator('.file-away')).toHaveCount(0);
});

// The list comes back from the server a moment after the tap. A row drawn anew then has its opening cut off.
test('a set’s row is the same one from the tap until it is saved', async ({ page, request }) => {
  await registerHousehold(page, request, 'Mo');
  await pickExercise(page, BENCH);
  // Marked before the server has it: the save waits for the mark.
  let marked = () => {};
  const mark = new Promise<void>((resolve) => { marked = resolve; });
  await page.route(/\/(live-)?sets$/, async (route) => {
    if (route.request().method() === 'POST') await mark;
    await route.continue();
  });
  await setStepperPair(page, 135, 5);
  await tapLogSet(page);
  const row = page.locator('.log-set-row').first();
  await row.evaluate((el) => { (el as HTMLElement & { mine?: boolean }).mine = true; });
  const saved = page.waitForResponse((r) => r.request().method() === 'POST' && /\/(live-)?sets$/.test(r.url()));
  marked();
  expect((await saved).ok()).toBe(true);
  await waitForOutboxDrain(page);
  // The list behind the save has been drawn by now, or draws within this.
  await page.waitForTimeout(1500);
  expect(await row.evaluate((el) => (el as HTMLElement & { mine?: boolean }).mine)).toBe(true);
});

test('the finished workout flies into History while the app is already back', async ({ page, request }) => {
  await registerHousehold(page, request, 'Mo');
  await pickExercise(page, BENCH);
  await logSetAt(page, 135, 5);
  await page.evaluate(() => {
    const seen = window as Window & { flights?: number };
    seen.flights = 0;
    new MutationObserver((changes) => changes.forEach((c) => c.addedNodes.forEach((n) => {
      if ((n as Element).classList?.contains('file-away')) seen.flights! += 1;
    }))).observe(document.body, { childList: true });
  });
  await workoutBar(page).getByRole('button', { name: 'End workout' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'End workout' }).click();
  // A one-person household is asked who else trains with them; closing that is what files the card.
  const done = page.getByRole('dialog', { name: 'Workout done' });
  if (await done.isVisible().catch(() => false)) await done.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page).toHaveURL(/history/);
  expect(await page.evaluate(() => (window as Window & { flights?: number }).flights)).toBe(1);
  await expect(page.locator('.file-away')).toHaveCount(0);
});

test('a first set ever: the mark comes together, Nice works at once, and nothing stays behind', async ({ page, request }) => {
  await registerHousehold(page, request, 'Mo');
  const answered = page.waitForResponse((r) => /\/exercises\/[^/]+\/summary/.test(r.url()) && r.ok());
  await pickExercise(page, BENCH);
  await answered;
  await setStepperPair(page, 135, 5);
  await tapLogSet(page);
  const card = page.getByRole('dialog', { name: 'Your first set in Huddle!' });
  await expect(card).toBeVisible();
  await expect(card.locator('.huddle-dot')).toHaveCount(4);
  await expect.poll(() => moving(page)).toBe(0);
  await expect(card.locator('.huddle-dot, .huddle-glow')).toHaveCount(0);
  await expect(card.locator('.celebration-mark svg')).toBeVisible();
  await card.getByRole('button', { name: 'Nice' }).click();
  await expect(scrim(page)).toHaveCount(0);
});

// What the added routine leaves on the page once it has settled, and that it did settle.
async function addShared(page: Page, request: Parameters<typeof registerHousehold>[1]) {
  await registerHousehold(page, request, 'Pat');
  const signed = await signedIn(page, request);
  const [{ id: personId }] = await call(request, signed, 'get', '/api/people');
  const [{ id: exerciseId }] = await call(request, signed, 'get', '/api/exercises');
  const mine = await call(request, signed, 'post', `/api/people/${personId}/routines`, { name: 'Zorp Settles', exercises: [{ exerciseId }] });
  const { code } = await call(request, signed, 'post', `/api/people/${personId}/routines/${mine.id}/share`, {});
  const device = await page.context().browser()!.newContext({ baseURL: new URL(page.url()).origin, reducedMotion: await page.evaluate(() => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduce' : 'no-preference')) });
  const adder = await device.newPage();
  await registerHousehold(adder, request, 'Fran');
  await adder.goto(`/r/${code}`);
  await adder.evaluate(() => {
    const seen = window as Window & { covers?: number };
    seen.covers = 0;
    new MutationObserver((changes) => changes.forEach((c) => c.addedNodes.forEach((n) => {
      if ((n as Element).classList?.contains('settling-cover')) seen.covers! += 1;
    }))).observe(document.body, { childList: true, subtree: true });
  });
  await adder.getByRole('button', { name: 'Add Zorp Settles' }).click();
  await expect(adder).toHaveURL(/\/app\/routines\/\d+$/);
  await expect.poll(() => moving(adder)).toBe(0);
  await expect(adder.locator('.settling-cover, [data-settling]')).toHaveCount(0);
  await expect(adder.getByRole('heading', { name: 'Zorp Settles' })).toHaveCount(1);
  const covers = await adder.evaluate(() => (window as Window & { covers?: number }).covers);
  await device.close();
  return covers;
}

test('a shared routine’s cover settles into your own copy, once', async ({ page, request }) => {
  expect(await addShared(page, request)).toBe(1);
});

test('the raised pill glides to whoever is picked, however fast', async ({ page, request }) => {
  await registerHousehold(page, request, 'Mo');
  await addPerson(page, 'Sam');
  await addPerson(page, 'Jo');
  const row = page.locator('.person-pill-scroll');
  const gliding = await row.evaluate(async (el) => {
    const pills = [...el.querySelectorAll<HTMLElement>('[data-person]')];
    let most = 0;
    for (const i of [0, 1, 2, 0, 2, 1]) {
      pills[i].click();
      await new Promise((r) => setTimeout(r, 60));
      most = Math.max(most, el.querySelectorAll('.person-pill-glide').length);
    }
    return most;
  });
  expect(gliding).toBe(1);
  await expect(row.locator('.person-pill-glide')).toHaveCount(0);
  await expect(row).not.toHaveAttribute('data-gliding');
  await expect(row.locator('.person-pill--on')).toHaveText(/Sam/);
});

// Right after registering, and right after upgrading (Nate: "two of the most special moments").
const dayOne = (page: Page) => page.getByRole('dialog', { name: 'Welcome to Huddle' });
const unlocks = (page: Page) => page.getByRole('dialog', { name: 'Welcome to Huddle Plus' });
async function upgraded(page: Page) {
  await page.route('**/api/billing/checkout-session/*/reconcile', (route) => route.fulfill({ json: { plan: 'PLUS', status: 'ACTIVE' } }));
  await page.goto('/app/billing?checkout=cs_test_fake_session_id');
  await expect(unlocks(page)).toBeVisible();
}

test('Day 1 lands, says who it is for, and flies into Log on Not now', async ({ page, request }) => {
  await registerHousehold(page, request, 'Mo', { keepWelcome: true });
  await expect(dayOne(page)).toBeVisible();
  await expect.poll(() => moving(page)).toBe(0);
  await expect(dayOne(page).getByRole('heading', { name: 'Welcome, Mo' })).toBeInViewport({ ratio: 1 });
  await expect(dayOne(page).getByRole('img', { name: 'Huddle' })).toBeVisible();
  const flew = page.evaluate(() => new Promise((resolve) => {
    new MutationObserver((_, watch) => {
      if (document.querySelector('.file-away .day-one')) { watch.disconnect(); resolve(true); }
    }).observe(document.body, { childList: true, subtree: true });
  }));
  await dayOne(page).getByRole('button', { name: 'Not now' }).click();
  expect(await flew).toBe(true);
  await expect(dayOne(page)).toHaveCount(0);
  await pickExercise(page, BENCH);
  await expect(page.locator('.file-away')).toHaveCount(0);
});

test('Show me around works while the 1 is still falling', async ({ page, request }) => {
  await registerHousehold(page, request, 'Mo', { keepWelcome: true });
  await expect(dayOne(page)).toBeVisible();
  await dayOne(page).getByRole('button', { name: 'Show me around' }).evaluate((el: HTMLElement) => el.click());
  await expect(dayOne(page)).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Everything starts on the Log tab' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
});

test('the padlocks open, a tap finishes them early, and Done leaves nothing behind', async ({ page, request }) => {
  await registerHousehold(page, request, 'Mo');
  await upgraded(page);
  await expect(page.locator('.unlocks-lock')).toHaveCount(6);
  await unlocks(page).getByText('All-time PRs and Trends').last().click();
  await expect(page.locator('.unlocks-lock')).toHaveCount(0, { timeout: 500 });
  expect(await moving(page)).toBe(0);
  await expect(unlocks(page).getByRole('heading', { name: 'It’s all open' })).toBeVisible();
  await unlocks(page).getByRole('button', { name: 'Done' }).click();
  await expect(unlocks(page)).toHaveCount(0);
  await expect(page.locator('.unlocks')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Plan & billing' })).toBeInViewport();
});

// Small phone, phone on its side, iPad: the way out is on the screen, never below it.
for (const [width, height] of [[320, 568], [667, 375], [1024, 1366]]) {
  test(`with Reduce Motion both are simply there, and fit ${width} by ${height}`, async ({ page, request }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await registerHousehold(page, request, 'Mo', { keepWelcome: true });
    await expect(dayOne(page)).toBeVisible();
    expect(await moving(page)).toBe(0);
    await expect(dayOne(page).getByRole('button', { name: 'Not now' })).toBeInViewport({ ratio: 1 });
    await dayOne(page).getByRole('button', { name: 'Not now' }).click();
    await expect(page.locator('.file-away')).toHaveCount(0);
    await upgraded(page);
    await expect(page.locator('.unlocks-lock')).toHaveCount(0);
    await expect(unlocks(page).getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
    await unlocks(page).getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.unlocks')).toHaveCount(0);
  });
}

test('with Reduce Motion the first set, an added routine and a switch are simply there', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await addShared(page, request)).toBe(0);
  await addPerson(page, 'Sam');
  const row = page.locator('.person-pill-scroll');
  const glides = await row.evaluate(async (el) => {
    el.querySelector<HTMLElement>('[data-person]')!.click();
    await new Promise((r) => setTimeout(r, 60));
    return el.querySelectorAll('.person-pill-glide').length;
  });
  expect(glides).toBe(0);
  await pickExercise(page, BENCH);
  await tapLogSet(page);
  await expect(scrim(page)).toBeVisible();
  await expect(page.locator('.huddle-dot')).toHaveCount(0);
  expect(await moving(page)).toBe(0);
});
