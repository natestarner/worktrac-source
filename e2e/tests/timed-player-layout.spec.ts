import { expect, test, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { addPerson } from './support/people';

// Everyone's row in a family run shows at its full height on every screen (Duet, Dec 14). The player
// used to be exactly one screen tall, so on a short one the rows shrank: at 320x416 they vanished, at
// 320x520 one person hid in a tiny scroll box inside the rows. Now a screen too short for them makes
// the player PAGE scroll as a whole, with no scroll area of its own in the rows and nothing sideways.
// Pure layout: nothing here touches the network, so it is the same in every connectivity mode.

const NAME = 'Zorp Layout Circuit';
const SIZES = [
  { width: 320, height: 416 },
  { width: 320, height: 520 },
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
];

function personPill(page: Page, name: string) {
  return page.locator('.person-pill-scroll').getByRole('button', { name: new RegExp(`\\b${name}\\b`) });
}

async function startFamilyRun(page: Page, request: Parameters<typeof registerHousehold>[1], people: string[]) {
  const email = await registerHousehold(page, request, 'Nate');
  await addPerson(page, 'Sam');
  await addPerson(page, 'Alex');
  await setEarlyAccess(request, email, 'family_routines');
  await setEarlyAccess(request, email, 'timed_routines');
  await page.reload();
  await personPill(page, 'Nate').click();

  await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  const builder = routineBuilder(page);
  await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  // A reps step first: it plays Until done, so each person gets a Done check on their row.
  await addExercisesToRoutine(page, ['Barbell Bench Press', 'Plank']);
  await builder.getByRole('switch', { name: 'Timed' }).check();
  await builder.getByRole('switch', { name: 'Family' }).check();
  await builder.getByRole('button', { name: 'Save routine' }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);

  await page.getByRole('button', { name: /^Start / }).click();
  const ask = page.getByRole('dialog', { name: "Who's doing this?" });
  for (const name of people) await ask.getByRole('checkbox', { name }).check();
  await ask.getByRole('button', { name: `Start for ${people.length + 1}` }).click();
  const player = page.getByRole('region', { name: 'Routine player' });
  // Past the 10-second count-in, onto the Until done step.
  await expect(player.getByRole('heading', { name: 'Barbell Bench Press' })).toBeVisible({ timeout: 20_000 });
  return player;
}

for (const others of [['Sam'], ['Sam', 'Alex']]) {
  const everyone = ['Nate', ...others];

  test(`every person's row shows in full with ${everyone.length} people, at any screen size`, async ({ page, request }) => {
    const player = await startFamilyRun(page, request, others);
    const lanes = player.getByRole('list', { name: 'Targets' });

    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.evaluate(() => window.scrollTo(0, 0));
      const at = `${size.width}x${size.height}`;

      await expect(lanes.getByRole('listitem'), at).toHaveCount(everyone.length);
      // No scroll area inside the rows, and every row at its own height.
      const list = await lanes.evaluate((el) => ({
        overflowY: getComputedStyle(el).overflowY,
        scroll: el.scrollHeight,
        client: el.clientHeight,
        rows: Array.from(el.children).map((li) => li.getBoundingClientRect().height),
      }));
      for (const height of list.rows) expect(height, at).toBeGreaterThanOrEqual(44);
      expect(list.scroll, at).toBeLessThanOrEqual(list.client + 1);
      expect(list.overflowY, at).toBe('visible');

      // Two per row at every size, an odd last one in the left half (Nate, Dec 22).
      // offsetLeft/Top, not the drawn box: the tiles slide in as each step starts.
      const tiles = await lanes
        .getByRole('listitem')
        .evaluateAll((els) => (els as HTMLElement[]).map((el) => ({ x: el.offsetLeft, y: el.offsetTop, width: el.offsetWidth })));
      expect(tiles[1].y, at).toBe(tiles[0].y);
      expect(tiles[1].x, at).toBeGreaterThan(tiles[0].x);
      if (tiles.length > 2) {
        expect(tiles[2].y, at).toBeGreaterThan(tiles[0].y);
        expect(tiles[2].x, at).toBe(tiles[0].x);
        expect(Math.abs(tiles[2].width - tiles[0].width), at).toBeLessThanOrEqual(1);
      }

      // Nothing sideways.
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(sideways, at).toBeLessThanOrEqual(0);

      // Everyone's Done, the Next bar and the controls can all be reached by scrolling the page: a
      // trial click scrolls to each and checks a tap there would land on it. (Not a ratio-1 viewport
      // check: scrolled into view at the bottom edge, a button can sit a sub-pixel past it.)
      const reachable = [
        ...everyone.map((name) => player.getByRole('button', { name: `${name} done`, exact: true })),
        player.getByRole('button', { name: /continue to/i }),
        player.getByRole('button', { name: 'Pause', exact: true }),
        player.getByRole('button', { name: 'Skip step', exact: true }),
      ];
      for (const control of reachable) await control.click({ trial: true });
      const clock = player.locator('.player-clock-time');
      await clock.scrollIntoViewIfNeeded();
      await expect(clock, at).toBeInViewport();
    }

    // Nate's rule (loop 4): two or three people and no note fit a 320x568 phone with nothing to scroll.
    await page.setViewportSize({ width: 320, height: 568 });
    // Polled: the step's picture gives back its room a frame after the screen shrinks.
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight))
      .toBeLessThanOrEqual(0);

    // A phone on its side: every name is on screen without scrolling, clear of the Next bar and the
    // controls (they used to cover the names).
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const name of everyone) {
      await expect
        .poll(async () => {
          const tile = await lanes.getByRole('listitem').filter({ hasText: name }).boundingBox();
          const dock = await player.locator('.player-dock').boundingBox();
          return tile!.y + tile!.height - dock!.y;
        }, name)
        .toBeLessThanOrEqual(0);
    }
    // What comes next is right of the controls it shares the row with (Nate, 2026-12-26).
    // Polled: Safari's engine is still laying the turned screen out on the first read.
    await expect
      .poll(async () => {
        const addTime = await player.getByRole('button', { name: 'Add time, 30 seconds' }).boundingBox();
        const next = await player.getByRole('button', { name: /continue to/i }).boundingBox();
        return next!.x - (addTime!.x + addTime!.width);
      })
      .toBeGreaterThanOrEqual(0);

    // With room to spare (a desktop window), the player is still one screen: nothing to scroll.
    await page.setViewportSize(SIZES[SIZES.length - 1]);
    const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    expect(overflow).toBeLessThanOrEqual(1);
  });
}
