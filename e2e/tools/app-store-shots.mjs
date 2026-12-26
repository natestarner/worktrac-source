/* App Store screenshots of the real app, at the pixel sizes App Store Connect asks for.
 *
 * Signs in to an existing household (the reviewer demo, or a local copy made by
 * tools/demo-household.mjs) and captures each screen at:
 *
 *   iphone63  Dynamic Island, medium  402 x 874 CSS px @3x = 1206 x 2622  (REQUIRED: App Store
 *             Connect's default iPhone slot, the iPhone 17 Pro / 16 Pro size)
 *   iphone    Dynamic Island, large   440 x 956 CSS px @3x = 1320 x 2868  (optional: Pro Max, under
 *             "View All Sizes in Media Manager")
 *   ipad    13" display  1032 x 1376 CSS px @2x = 2064 x 2752  (required: Huddle runs on iPad)
 *
 * Usage (from e2e/):
 *   FRONTEND=https://app.huddle.fitness EMAIL=... PASSWORD=... node tools/app-store-shots.mjs <outDir>
 *
 *   DEVICES=iphone63,iphone,ipad   which sizes (default all three)
 *   API=...                 the backend origin; default: the frontend's /config.json apiUrl.
 *                           Set it against a local stack, whose apiUrl is relative (/api).
 *   ALLOW_WRITES=1          also capture the scenes that WRITE -- mid-workout with the rest timer
 *                           running, the PR celebration, and the family routine playing (starting a
 *                           timed routine starts a workout). Off by default, so pointing this at the
 *                           production reviewer account changes nothing.
 *
 *   AI_APPS=1               also capture Settings' "Connected AI apps" (read-only). Needs a household on
 *                           Plus with Claude, ChatGPT and Grok all connected to its owner, each
 *                           sharing Alex, Sam and Jordan. It stops rather than capture an app that
 *                           isn't connected, or the Plus upsell.
 *
 * The routine scenes (Huddle 2.0) need the family timed routine demo-household.mjs writes
 * ("Saturday Circuit"; --family-routine adds it to an account already seeded). The builder scene is
 * read-only; the player scene starts it for all three, captures the first circuit step, then ends it
 * and discards the review, which also ends the workout it opened while that workout is still empty.
 *
 * Files are numbered in STORE order, not capture order: only the first two or three show in search
 * results, so they carry the pitch (log fast, celebrate records, watch strength climb).
 *
 * Framing: a screen that opens on chrome a buyer doesn't care about (a Free-plan notice, filters,
 * action buttons) is scrolled so its best content sits just under the sticky person/tab bar. That
 * is a scroll position anyone can reach, not an edit -- nothing on the page is hidden or restyled.
 *
 * The write scenes log one Back Squat set for Sam and three for Alex (his third a real est.-1RM
 * record), then DELETE exactly those sets and end both workouts, so the account goes back to its
 * seeded state. They refuse to run if either already has a workout in progress -- that would be
 * someone else's, and the cleanup would delete it.
 *
 * Every image is a capture of the running app -- no mockups -- the same rule the marketing site's
 * screenshots follow (docs/marketing-site.md). The iOS status bar is not drawn: these are web
 * captures at device size, and a hand-drawn status bar would be exactly the kind of mockup that
 * rule exists to keep out.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const FRONTEND = process.env.FRONTEND || 'http://localhost:3001';
const OUT = process.argv[2] || './app-store-shots';
const { EMAIL, PASSWORD } = process.env;
const ALLOW_WRITES = process.env.ALLOW_WRITES === '1';
const AI_APPS = process.env.AI_APPS === '1';
const DEVICES = {
  iphone63: { viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  iphone: { viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  ipad: { viewport: { width: 1032, height: 1376 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const which = (process.env.DEVICES || 'iphone63,iphone,ipad').split(',');
if (!EMAIL || !PASSWORD) throw new Error('set EMAIL and PASSWORD for the household to capture');
const API = process.env.API || (await (await fetch(`${FRONTEND}/config.json`)).json()).apiUrl;

// The write scenes' sets, chosen against Alex's seeded squat (best est. 1RM 277.5 = 225 x 7): two
// working sets that are not records, then one that is (235 x 6 = est. 282).
const WORKING_SETS = [[225, 5], [225, 6]];
const RECORD_SET = [235, 6];
// Sam's one set, well under her best squat, so it is never a record: it puts her mid-workout too, and
// panel 2's lifted person row shows two people resting (their rings), not one.
const SAM_SET = [165, 5];
// The family timed routine demo-household.mjs writes.
const ROUTINE = 'Saturday Circuit';

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  for (const device of which) await capture(device);
} finally {
  await browser.close();
}

async function capture(device) {
  const ctx = await browser.newContext({ ...DEVICES[device], colorScheme: 'light' });
  const page = await ctx.newPage();

  // Loaded means no skeleton anywhere and the network quiet -- a shot taken a beat early shows grey
  // placeholder bars where Last time and Best belong.
  const settle = async () => {
    await page.waitForLoadState('networkidle');
    await page.waitForFunction(() => !document.querySelector('[class*="skeleton" i]'), null, { timeout: 30_000 });
    await page.waitForTimeout(800); // charts and the refresh indicator
  };
  const shot = async (name) => {
    await settle();
    await page.screenshot({ path: `${OUT}/${device}-${name}.png` });
    console.log(`${device}-${name}.png`);
  };
  const tab = async (name) => {
    await page.getByRole('link', { name, exact: true }).click();
    await settle();
    // The app keeps the window's scroll position across a tab switch; every screen starts from its top.
    await page.evaluate(() => window.scrollTo(0, 0));
  };
  const person = async (name) => {
    await page.locator('.person-pill-scroll').getByRole('button', { name: new RegExp(name) }).click();
    await settle();
  };
  // Scroll so `locator`'s top sits `gap` CSS px under the sticky chrome. Repeats because charts lay
  // out lazily as they scroll in, which moves everything below them after the first scroll.
  // With `card`, the edge parked is the bordered card around the text, not the text itself -- so
  // the gap above it is the page's own spacing and no sliver of the card above shows.
  const park = async (locator, gap, { card = false } = {}) => {
    await locator.waitFor();
    for (let i = 0; i < 5; i++) {
      const delta = await locator.evaluate((el, [g, toCard]) => {
        let target = el;
        while (toCard && target.parentElement && getComputedStyle(target).borderTopWidth === '0px') target = target.parentElement;
        const chrome = document.querySelector('.app-chrome')?.getBoundingClientRect().bottom ?? 0;
        return target.getBoundingClientRect().top - chrome - g;
      }, [gap, card]);
      if (Math.abs(delta) < 1) return;
      await page.evaluate((d) => window.scrollBy(0, d), delta);
      await page.waitForTimeout(400);
    }
  };
  // The Routines list's card for the family routine: its name opens the routine's page, and Start
  // is named for the routine.
  const routineCard = () => page.getByTestId('routine-card').filter({ has: page.getByRole('button', { name: ROUTINE, exact: true }) });
  const openExercise = async (name) => {
    await tab('Log');
    const backToPicker = page.getByRole('button', { name: '← Log' });
    if (await backToPicker.isVisible()) await backToPicker.click();
    await page.getByRole('button', { name, exact: true }).first().click();
    await page.getByRole('button', { name: /^Log set/ }).waitFor();
    await settle();
  };

  await page.goto(`${FRONTEND}/login`);
  // By label, as tests/support/auth.ts#loginAs signs in: the fields lost their placeholders.
  await page.getByLabel('Email', { exact: true }).fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(/\/app\//, { timeout: 60_000 });
  await settle();

  // ---- read-only scenes, before anything is logged (a live workout puts its bar on every screen)
  await person('Sam');
  // Sam is a woman, and the muscle map draws the male body until a person chooses. The choice is
  // device-local (AppStateContext's bodyFigure, never sent to the server), so making it here,
  // through the About sheet's own switch, writes nothing to the account.
  await openExercise('Barbell Back Squat');
  await page.getByRole('button', { name: /^About this exercise/ }).click();
  await page.getByRole('button', { name: 'Show a female body' }).click();
  await page.keyboard.press('Escape');
  await tab('Trends');
  await page.locator('select').last().selectOption({ label: 'Barbell Back Squat' });
  if (device.startsWith('iphone')) {
    await park(page.getByText(/^Exercise progress/).first(), 12, { card: true });
    await shot('03-progress-chart');
    await page.evaluate(() => window.scrollTo(0, 0));
    // Below the summary cards: a Tuesday-morning "0 workouts, -4 vs last week" is no pitch, and
    // neither is the Volume card once the seeded weeks age (2026-11-09: "-20% vs last month").
    await park(page.getByText(/^Consistency/).first(), 12, { card: true });
  } else {
    // The iPad lays Streak, This week and Volume out as one row, and the page is too short to park
    // the progress chart at the top -- so one Trends shot, from the heatmap down: the weekly bars
    // and the squat chart both fit under it.
    await park(page.getByText(/^Consistency/).first(), 12, { card: true });
  }
  await shot('04-trends-overview');

  // The muscle map: the bodies shaded by sets, with the per-muscle readout beside or under them.
  // Shows the drawings only while the account's muscle highlighter is on (off by default; the
  // demo household has it on since 2026-11-09) -- off, the card holds a "turned off" note instead.
  await park(page.getByText(/^Muscles worked/).first(), 12, { card: true });
  await shot('08-muscles');

  await person('Alex');
  await tab('PRs');
  await park(page.getByText('Record', { exact: true }).first(), 12);
  await shot('05-prs');

  await tab('History');
  await park(page.locator('.history-block-label').first(), 12, { card: true });
  await shot('06-history');

  await tab('Log');
  const backToPicker = page.getByRole('button', { name: '← Log' });
  if (await backToPicker.isVisible()) await backToPicker.click();
  await shot('07-start-workout');

  // The routine builder: the warm-up, the Workout repeating 3 times with its round rest, the
  // cool-down. Alex made it, so it opens in his builder.
  await tab('Routines');
  await routineCard().getByRole('button', { name: ROUTINE, exact: true }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.waitForURL(/\/app\/routines\/\d+\/edit/);
  // Scrolled to the steps (Nate, 2026-12-13): the name and settings above them say little; the
  // warm-up, the repeating block and the cool-down are the picture.
  await settle();
  await page.locator('.routine-section-head, .routine-builder-section').first().evaluate((el) => {
    const bar = document.querySelector('.routine-builder-topbar')?.getBoundingClientRect().height ?? 0;
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - bar - 16);
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${device}-09-routine-builder.png` });
  console.log(`${device}-09-routine-builder.png`);
  // Nothing was changed, so Cancel leaves without a draft, back to the page it was opened from.
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.waitForURL(/\/app\/routines(\/\d+)?$/);

  if (AI_APPS) await aiAppsScene();
  if (ALLOW_WRITES) await routinePlayerScene();
  if (ALLOW_WRITES) await writeScenes();
  await ctx.close();

  // Settings' own page for the AI connections. Never presses Set up or Disconnect.
  async function aiAppsScene() {
    await page.goto(`${FRONTEND}/app/settings/ai`);
    await page.getByRole('heading', { name: 'Connected AI apps' }).waitFor();
    await settle();
    const rows = await page.getByTestId('ai-connection').allInnerTexts();
    const ready = rows.length === 3 && ['Claude', 'ChatGPT', 'Grok'].every((app) =>
      rows.some((row) => row.includes(app) && ['Alex', 'Sam', 'Jordan'].every((name) => row.includes(name))));
    if (!ready) throw new Error('connect Claude, ChatGPT and Grok to this account first, each sharing Alex, Sam and Jordan');
    await page.evaluate(() => window.scrollTo(0, 0));
    await park(page.getByRole('heading', { name: 'Connected AI apps' }), 12);
    await shot('11-ai-apps');
    await tab('Log');
  }

  async function routinePlayerScene() {
    const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
    const get = async (path) => {
      const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`GET ${path} -> ${res.status}`);
      return res.status === 204 ? null : res.json();
    };
    for (const p of await get('/api/people')) {
      if (await get(`/api/people/${p.id}/sessions/live`)) {
        throw new Error(`${p.name} already has a workout in progress -- not starting the routine over it`);
      }
    }
    await tab('Routines');
    await routineCard().getByRole('button', { name: `Start ${ROUTINE}` }).click();
    const ask = page.getByRole('dialog', { name: "Who's doing this?" });
    for (const name of ['Sam', 'Jordan']) await ask.getByRole('checkbox', { name }).check();
    await ask.getByRole('button', { name: 'Start for 3' }).click();
    const player = page.getByRole('region', { name: 'Routine player' });
    try {
      // Past the 10-second count-in onto the warm-up, then on to the circuit, where each person's
      // own target sits under their name beside the one clock.
      await player.getByRole('heading', { name: 'Jump Rope' }).waitFor({ timeout: 30_000 });
      await player.getByRole('button', { name: 'Skip step', exact: true }).click();
      await player.getByRole('heading', { name: 'Kettlebell Swing' }).waitFor({ timeout: 30_000 });
      await page.waitForTimeout(6_000); // a few seconds on the clock reads as a workout, not a demo
      await page.screenshot({ path: `${OUT}/${device}-10-routine-player.png` });
      console.log(`${device}-10-routine-player.png`);
    } finally {
      // End it and discard the review: nothing was logged, and discarding ends the empty workout.
      await player.getByRole('button', { name: 'End', exact: true }).click();
      await page.getByRole('dialog', { name: `End ${ROUTINE}?` }).getByRole('button', { name: 'End' }).click();
      const review = page.getByRole('region', { name: 'Routine review' });
      await review.getByRole('button', { name: 'Discard this routine' }).click();
      await page.getByRole('dialog', { name: 'Discard this routine?' }).getByRole('button', { name: 'Discard' }).click();
      await review.waitFor({ state: 'detached' });
      await page.waitForLoadState('networkidle');
      for (const p of await get('/api/people')) {
        if (await get(`/api/people/${p.id}/sessions/live`)) console.log(`WARNING: ${p.name} still has a live workout`);
      }
      console.log('cleaned up: routine ended and its review discarded');
    }
  }

  async function writeScenes() {
    const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
    const call = async (method, path) => {
      const res = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}`);
      return res.status === 204 ? null : res.json();
    };
    const people = await call('GET', '/api/people');
    const loggers = ['Sam', 'Alex'].map((name) => people.find((p) => p.name === name));
    for (const p of loggers) {
      if (await call('GET', `/api/people/${p.id}/sessions/live`)) {
        throw new Error(`${p.name} already has a workout in progress -- not logging over it (and not deleting it)`);
      }
    }
    try {
      await person('Sam');
      await openExercise('Barbell Back Squat');
      await logSet(...SAM_SET);
      await person('Alex');
      await openExercise('Barbell Back Squat');
      // The 6.3" screen is shorter: a second set row would sit under the session bar, so it logs one.
      for (const [w, r] of device === 'iphone63' ? WORKING_SETS.slice(0, 1) : WORKING_SETS) await logSet(w, r);
      // Most of a minute on Alex's rest clock reads as the middle of a workout; a few seconds reads as
      // a demo. Sam logged first, and both must still be inside the 90s target: past it a ring is full.
      await page.waitForTimeout(45_000);
      // Logging scrolls the page to reach the button. Panel 2 of app-store-photo-panels.mjs crops the
      // person row out of this capture at a fixed place, so it is always taken from the top.
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot('01-log-mid-workout');

      await logSet(...RECORD_SET);
      await page.getByText('New PR!').waitFor();
      await page.waitForTimeout(1200); // past the entrance animation, confetti still falling
      await page.screenshot({ path: `${OUT}/${device}-02-pr-celebration.png` });
      console.log(`${device}-02-pr-celebration.png`);
      await page.keyboard.press('Escape');
    } finally {
      // Delete exactly this run's sets (the guard above means the live workouts are ours), then end them.
      await page.waitForLoadState('networkidle');
      for (const p of loggers) {
        const live = await call('GET', `/api/people/${p.id}/sessions/live`);
        if (!live) continue;
        const squat = (await call('GET', `/api/people/${p.id}/exercises`)).find((e) => e.name === 'Barbell Back Squat');
        for (const s of await call('GET', `/api/sessions/${live.id}/sets?exerciseId=${squat.id}`)) {
          await call('DELETE', `/api/sets/${s.id}`);
        }
        await call('POST', `/api/people/${p.id}/sessions/live/end`);
        console.log(`cleaned up: ${p.name}'s workout ${live.id} emptied and ended`);
      }
    }
  }

  async function logSet(weight, reps) {
    const before = await page.getByText(/^Set \d+$/).count();
    for (const [label, value] of [['Weight (lb)', weight], ['Reps', reps]]) {
      const box = page.getByRole('textbox', { name: label });
      await box.fill(String(value));
      await box.press('Enter');
    }
    await page.getByRole('button', { name: /^Log set/ }).click();
    await page.getByText(`Set ${before + 1}`, { exact: true }).waitFor();
  }
}
