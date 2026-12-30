import { test, expect, Page, Browser } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addPerson } from './support/people';
import { logSetButton, pickExercise } from './support/exercises';

// A phone on its side (Nate, 2026-12-26; index.css, "A phone on its side"): the tabs are down the left
// edge, there is no logo row, and an open exercise has Log set beside it. Everything else as wide and as
// short, an iPad's split window with the keyboard up or a small browser window, keeps its own layout.
//
// setViewportSize gives the page a screen of the same size, which is what makes it a phone here; the last
// test sets a bigger screen of its own.

const SIZES = [
  { width: 852, height: 393 }, // iPhone 16
  { width: 667, height: 375 }, // iPhone SE
  { width: 640, height: 330 }, // a small Android, under its browser's bars
];

const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

const sidewaysOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function startRoutine(page: Page, request: Parameters<typeof registerHousehold>[1], timed: boolean) {
  const { apiUrl } = await (await request.get('/config.json')).json();
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const headers = { Authorization: `Bearer ${token}` };
  const [person] = await (await request.get(`${apiUrl}/api/people`, { headers })).json();
  const catalog: { id: number; name: string }[] = await (await request.get(`${apiUrl}/api/exercises`, { headers })).json();
  const id = (name: string) => catalog.find((e) => e.name === name)!.id;
  const step = timed
    ? {
        stepMode: 'countdown',
        durationSeconds: 600,
        restAfterSeconds: 60,
        targetWeight: 172.5,
        targetReps: 12,
        targetUnit: 'lb',
        note: 'Slow on the way down, then drive up hard',
      }
    : {};
  const created = await request.post(`${apiUrl}/api/people/${person.id}/routines`, {
    headers,
    data: {
      name: 'Sideways',
      ...(timed ? { routineType: 'timed', rounds: 2, roundRestSeconds: 60 } : {}),
      exercises: ['Barbell Back Squat', 'Barbell Bench Press'].map((name, i) => ({
        exerciseId: id(name),
        ...step,
        ...(timed && i === 1 ? { stepMode: 'until_done', durationSeconds: null } : {}),
      })),
    },
  });
  expect(created.ok(), await created.text()).toBe(true);
  await page.reload();
  await page.locator('.person-pill', { hasText: person.name }).click();
  await page.getByRole('button', { name: 'Start Sideways', exact: true }).click();
}

test.describe('A phone on its side', () => {
  test('tabs down the left edge, and Log set beside the exercise, at every phone size', { tag: '@critical' }, async ({ page, request }) => {
    await registerHousehold(page, request, 'Sidney');
    await addPerson(page, 'Robin');
    await startRoutine(page, request, false);
    await expect(logSetButton(page)).toBeVisible();

    for (const size of SIZES) {
      const at = `${size.width}x${size.height}`;
      await page.setViewportSize(size);
      await expect(page.locator('.header-bar'), at).toHaveCount(0);
      await expect(page.getByRole('button', { name: /account menu/i }), at).toBeVisible();

      const tabs = await box(page, '.tabs-nav-bar');
      expect(tabs.x, at).toBe(0);
      expect(tabs.y, at).toBe(0);
      expect(tabs.width, at).toBeLessThan(80);
      expect(tabs.height, at).toBeCloseTo(size.height, 0);
      for (const name of ['Log', 'History', 'PRs', 'Routines', 'Trends']) {
        const tab = await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name, exact: true }).boundingBox();
        expect(tab!.height, `${name} at ${at}`).toBeGreaterThanOrEqual(44);
      }

      // The page, the people and the workout bar all start where the tabs end.
      for (const part of ['.person-pill-bar', '#main-content', '.session-bar']) {
        expect((await box(page, part)).x, `${part} at ${at}`).toBeGreaterThanOrEqual(tabs.width);
      }

      // What it is on the left, Log set on the right, and all of Log set above the workout bar.
      const about = await box(page, '.exercise-detail-about');
      const card = await box(page, '.log-entry-card');
      const log = (await logSetButton(page).boundingBox())!;
      expect(card.x, at).toBeGreaterThanOrEqual(about.x + about.width);
      expect(log.y + log.height, at).toBeLessThanOrEqual((await box(page, '.session-bar')).y);
      expect(await sidewaysOverflow(page), at).toBeLessThanOrEqual(0);
    }

    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Trends', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/trends/);
    expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  });

  test('turning the phone keeps the weight being typed, and so does the keyboard', async ({ page, request }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await registerHousehold(page, request, 'Tilly');
    await pickExercise(page, 'Barbell Bench Press');
    const weight = page.getByRole('textbox', { name: 'Weight (lb)' });
    await weight.fill('135');
    await page.setViewportSize({ width: 852, height: 393 });
    await expect(page.locator('.header-bar')).toHaveCount(0);
    await expect(weight).toHaveValue('135');

    // The keyboard takes half of what is left (the app's page ends at its top).
    await weight.focus();
    await page.setViewportSize({ width: 852, height: 200 });
    await expect(weight).toBeInViewport();
    expect((await box(page, '.tabs-nav-bar')).x).toBe(0);
    expect((await box(page, '.log-entry-card')).x).toBeGreaterThan((await box(page, '.exercise-detail-about')).x);

    await page.setViewportSize({ width: 393, height: 852 });
    await expect(weight).toHaveValue('135');
    await weight.blur(); // upright, the tabs wait for the typing to end
    await expect(page.locator('.tabs-nav-bar')).toBeVisible();
    expect((await box(page, '.tabs-nav-bar')).width).toBe(393);
  });

  test('a timed routine for one: a big picture beside the clock, with nothing to scroll', async ({ page, request }) => {
    await registerHousehold(page, request, 'Tempo');
    await startRoutine(page, request, true);
    const player = page.locator('.player');
    const clock = player.locator('.player-clock-time');
    await player.getByRole('button', { name: /start now/i }).click();
    await expect(player.getByRole('heading', { name: 'Barbell Back Squat' })).toBeVisible();

    for (const size of SIZES.slice(0, 2)) {
      const at = `${size.width}x${size.height}`;
      await page.setViewportSize(size);
      // Polled: the picture is measured a frame after the screen turns.
      await expect.poll(async () => (await box(page, '.player-hero-thumb .exercise-thumb')).height, at).toBeGreaterThan(130);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), at).toBeLessThanOrEqual(0);
      const picture = await box(page, '.player-hero-thumb .exercise-thumb');
      const time = (await clock.boundingBox())!;
      const dock = await box(page, '.player-dock');
      expect(time.x, at).toBeGreaterThanOrEqual(picture.x + picture.width);
      expect(time.height, at).toBeGreaterThanOrEqual(60);
      expect(picture.y + picture.height, at).toBeLessThanOrEqual(dock.y);
      const target = (await player.getByRole('list', { name: 'Targets' }).boundingBox())!;
      expect(target.y + target.height, at).toBeLessThanOrEqual(dock.y);
    }

    // A rest shows what is next the same way (Nate, 2026-12-30).
    await player.getByRole('button', { name: 'Skip step' }).click();
    await expect(player.getByRole('heading', { name: 'Barbell Bench Press' })).toBeVisible();
    await player.getByRole('button', { name: /done, continue to/i }).click();
    await expect(player.getByRole('heading', { name: 'Rest before round 2' })).toBeVisible();
    // Polled: it flies in from the bar below.
    await expect.poll(async () => (await box(page, '.player-hero-thumb .exercise-thumb')).height).toBeGreaterThan(130);
    const next = await box(page, '.player-hero-thumb .exercise-thumb');
    const target = (await player.getByRole('list', { name: 'Targets' }).boundingBox())!;
    const time = (await clock.boundingBox())!;
    expect(time.x).toBeGreaterThanOrEqual(next.x + next.width);
    expect(target.y + target.height).toBeLessThanOrEqual((await box(page, '.player-dock')).y);
  });

  test('an iPad split window with its keyboard up, and a small computer window, keep the tabs on top', async ({ page, request, browser }) => {
    await registerHousehold(page, request, 'Paddy');
    const state = await page.context().storageState();
    const open = async (b: Browser, screen: { width: number; height: number }, viewport: { width: number; height: number }) => {
      const context = await b.newContext({ storageState: state, screen, viewport });
      const other = await context.newPage();
      await other.goto('/app/log');
      await expect(other.locator('.person-pill').first()).toBeVisible();
      await expect(other.locator('.header-bar')).toBeVisible();
      const tabs = await box(other, '.tabs-nav-bar');
      expect(tabs.width).toBeGreaterThan(600);
      expect(tabs.y).toBeGreaterThan(0);
      await context.close();
    };
    await open(browser, { width: 1194, height: 834 }, { width: 678, height: 410 });
    await open(browser, { width: 1440, height: 900 }, { width: 844, height: 390 });
  });
});
