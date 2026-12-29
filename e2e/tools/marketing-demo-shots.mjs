/* The marketing site's product images, captured from the reviewer demo household (Alex, Sam and
 * Jordan -- the same people the App Store screenshots show, made by tools/demo-household.mjs).
 * One household across the site and the store listing, and nobody's real family on a public page.
 *
 *   cd e2e
 *   FRONTEND=https://app.huddle.fitness EMAIL=... PASSWORD=... ALLOW_WRITES=1 \
 *     node tools/marketing-demo-shots.mjs ../marketing/assets
 *
 * Writes into <assetsDir>/shots/ and <assetsDir>/<OG_IMAGE>:
 *
 *   device-ipad.jpg      hero tablet (ipad scene): Alex mid-workout with Sam, Jordan and Riley resting, iPad
 *                        Air 11" landscape (1180 x 820). Riley is added for the picture and removed after.
 *   device-iphone.jpg    hero phone: the same workout on a 6.9" iPhone (440 x 956, less the status bar). ALSO the phone on the
 *                        app's sign-in page, so it is saved to frontend/src/assets/ too: the two must be
 *                        the same picture (scripts/check-marketing.sh fails when they are not).
 *                        SCENES=phone retakes this one alone.
 *   app-log.jpg          "Log a set in two taps": the log screen's content, cropped below the app's chrome.
 *                        app-log-phone.jpg is the same at phone width, for <picture> on small screens: a
 *                        1000px-wide capture shrunk to a phone's column leaves 5px text
 *   app-warmups.jpg      that workout's sets, the first marked as a warm-up
 *   app-trends-main.jpg  Sam's squat on its own page, est. 1RM climbing
 *   app-trends-secondary.jpg  the chart Trends opens with, counting Sam's workouts
 *   app-muscles.jpg      Sam's muscles, down to the fifth. These three are taken at phone width for every
 *                        screen: the page shows them in columns about as wide as a phone.
 *   app-plates.jpg       which plates go on each side for Alex's deadlift (plan scene)
 *   app-target.jpg       a target met last time, and the next weight offered (plan scene)
 *   app-swap.jpg         a full phone screen: the bench press's alternatives in a routine (plan scene). Made
 *                        with a "Push Day" routine that the scene adds and deletes.
 *   app-routine.jpg      the family routine playing for Alex, Sam and Jordan (Huddle 2.0): a full phone
 *                        screen like the offline one. Starting a timed routine starts a workout, so it
 *                        needs ALLOW_WRITES=1; it ends the run and discards the review, which ends the
 *                        empty workout. Needs demo-household.mjs's "Saturday Circuit" (--family-routine).
 *   app-clients.jpg      the trainers page: a trainer's phone between three clients' sets (clients scene).
 *                        LOCAL STACK ONLY: EMAIL is a throwaway household there, put on Pro, which the
 *                        scene fills with three clients. Not in the default SCENES.
 *   app-offline(-dark).jpg    the offline banner with two sets waiting, light and dark: a full phone
 *                        screen like the hero phone, since the page shows it in the same frame
 *   <OG_IMAGE>           the 1200 x 630 link preview, built from the hero phone capture
 *
 * "Everyone's in the huddle" is a video, not an image here: tools/marketing-demo-clip.mjs.
 *
 * The hero and log scenes LOG REAL SETS for Alex, so they need ALLOW_WRITES=1, refuse
 * to start if Alex already has a workout going, and delete exactly their own sets and end the
 * workout afterwards -- the same contract as tools/app-store-shots.mjs. The offline scene logs its
 * two sets with the network cut and closes the browser before reconnecting, so they never leave it.
 *
 * Device-framed images (the hero pair, the offline phone) are full screens at the device's real aspect ratio -- the
 * CSS bezel takes its shape from the image (.claude/rules/marketing.md). Each is captured at the
 * scale that makes the file exactly the size index.html declares, so nothing is resampled.
 *
 * TIMEZONE=<zone> is the browser's time zone, this machine's if left out. Pick one where it is about 9:41 AM
 * for the workout scenes: the workout bar says when the workout began, beside the clock drawn on the phone frame.
 *
 * NOW=2026-12-27T20:00:00Z starts the browser's clock there instead of today. For the trends and muscles
 * scenes, which write nothing: pick the Sunday that ends the household's last week, or this week's bar is empty.
 *
 * FRONTEND_DIST=../frontend/dist serves the app's own files from a local build at FRONTEND's
 * origin, so a frontend fix can be captured before it is deployed. config.json and the API stay
 * FRONTEND's, and so does the origin, which is what its CORS allows. Service workers are blocked,
 * or the deployed one would answer from its own precache.
 */
import { chromium } from 'playwright';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = process.env.FRONTEND || 'https://app.huddle.fitness';
const ASSETS = process.argv[2];
const { EMAIL, PASSWORD } = process.env;
if (!ASSETS || !EMAIL || !PASSWORD) throw new Error('usage: EMAIL=... PASSWORD=... node tools/marketing-demo-shots.mjs <assetsDir>');
// SCENES=trends,offline,og re-takes only the scenes that write nothing -- for when the demo account
// is in use (App Review signs in to it) and logging sets there would show up on their screen.
// Messaging apps cache a preview by its image URL, and the site serves assets for a week, so a
// changed image under the same name keeps unfurling as the old one. Give each new image a new name,
// and point every page's og:image / twitter:image at it.
// Declared up here, not beside ogImage(): the scenes run from top-level code above that function,
// so a const declared below them is still uninitialised when the og scene reads it.
const OG_IMAGE = 'og-image-2026-12-4.png';
const SCENES = (process.env.SCENES || 'trends,muscles,ipad,workout,plan,routine,offline,og').split(',');
for (const writer of ['ipad', 'workout', 'plan', 'phone', 'routine', 'clients']) {
  if (SCENES.includes(writer) && process.env.ALLOW_WRITES !== '1') {
    throw new Error(`the ${writer} scene writes: set ALLOW_WRITES=1, or leave it out of SCENES`);
  }
}
const SHOTS = join(ASSETS, 'shots');
// The sign-in page's phone (frontend/src/components/auth/AuthScene.jsx).
const SIGN_IN_PICTURE = join(dirname(fileURLToPath(import.meta.url)), '../../frontend/src/assets/device-iphone.jpg');
mkdirSync(SHOTS, { recursive: true });
// API=... is for a local stack, whose config.json gives a relative apiUrl (/api).
const API = process.env.API || (await (await fetch(`${FRONTEND}/config.json`)).json()).apiUrl;

// Chosen against Alex's seeded squat (best est. 1RM 277.5 = 225 x 7): working sets, not records.
const WARM_UPS = [[135, 5], [185, 3]];
const WORKING_SETS = [[225, 5], [225, 6]];
const EXERCISE = 'Barbell Back Squat';

const TABLET = { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1700 / 1180, isMobile: true, hasTouch: true };
const PHONE = { viewport: { width: 440, height: 956 }, deviceScaleFactor: 800 / 440, isMobile: true, hasTouch: true };
// The page draws the status bar itself, over the top 62pt of the frame (.device__status), so the hero phone
// is taken without that much height: otherwise the frame cuts the bottom tabs off.
const PHONE_UNDER_STATUS_BAR = { ...PHONE, viewport: { width: 440, height: 956 - 62 } };
// The plain figure cards: a tablet-width layout at 2x, downscaled by the <img> width/height, and the
// same cards at phone width for the page's small-screen <source>.
const FIGURE = { viewport: { width: 1000, height: 1100 }, deviceScaleFactor: 2 };
const FIGURE_PHONE = { viewport: { width: 440, height: 956 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

const browser = await chromium.launch();
try {
  for (const [name, scene] of [['trends', trends], ['muscles', muscles]]) {
    if (!SCENES.includes(name)) continue;
    const f = await open(FIGURE_PHONE);
    await scene(f);
    await f.ctx.close();
  }
  if (SCENES.includes('ipad')) await ipad();
  if (SCENES.includes('workout')) await withAlexsWorkout(workout);
  else if (SCENES.includes('phone')) await withAlexsWorkout(phoneAlone);
  if (SCENES.includes('plan')) await plan();
  if (SCENES.includes('routine')) await routine();
  if (SCENES.includes('clients')) await clients();
  if (SCENES.includes('offline')) for (const scheme of ['light', 'dark']) await offline(scheme);
  if (SCENES.includes('og')) await ogImage();
} finally {
  await browser.close();
}

// The app's API as the signed-in account.
async function apiFor(page) {
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  return async (method, path, body) => {
    const headers = { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) };
    const res = await fetch(`${API}${path}`, { method, headers, body: body && JSON.stringify(body) });
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}`);
    return res.status === 204 ? null : res.json();
  };
}

// Stops before anything is logged over somebody's open workout.
async function noneOpen(call, people) {
  for (const p of people) {
    if (await call('GET', `/api/people/${p.id}/sessions/live`)) {
      throw new Error(`${p.name} already has a workout in progress -- not logging over it (and not deleting it)`);
    }
  }
}

// Deletes the sets a scene logged of one exercise, and ends the workout they were in.
async function emptyWorkout(call, person, exercise) {
  const live = await call('GET', `/api/people/${person.id}/sessions/live`);
  if (!live) return;
  const { id } = (await call('GET', `/api/people/${person.id}/exercises`)).find((e) => e.name === exercise);
  for (const s of await call('GET', `/api/sessions/${live.id}/sets?exerciseId=${id}`)) await call('DELETE', `/api/sets/${s.id}`);
  await call('POST', `/api/people/${person.id}/sessions/live/end`);
  console.log(`cleaned up: ${person.name}'s workout ${live.id} emptied and ended`);
}

// Runs `scene` with Alex free to log, then deletes exactly the sets it logged and ends the workout.
async function withAlexsWorkout(scene) {
  const figure = await open(FIGURE);
  const call = await apiFor(figure.page);
  const alex = (await call('GET', '/api/people')).find((p) => p.name === 'Alex');
  await noneOpen(call, [alex]);
  try {
    await scene(figure);
  } finally {
    await emptyWorkout(call, alex, EXERCISE);
  }
  await figure.ctx.close();
}

async function open(device, colorScheme = 'light') {
  const DIST = process.env.FRONTEND_DIST;
  const ctx = await browser.newContext({ ...device, colorScheme, timezoneId: process.env.TIMEZONE, ...(DIST && { serviceWorkers: 'block' }) });
  if (DIST) {
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
    await ctx.route(`${FRONTEND}/**`, (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/config.json') return route.continue();
      const file = join(DIST, path);
      const served = existsSync(file) && statSync(file).isFile() ? file : join(DIST, 'index.html'); // SPA fallback
      return route.fulfill({ body: readFileSync(served), contentType: types[extname(served)] ?? 'application/octet-stream' });
    });
  }
  if (process.env.NOW) await ctx.clock.setSystemTime(process.env.NOW);
  const page = await ctx.newPage();
  const helpers = drive(page);
  await page.goto(`${FRONTEND}/login`);
  // By label, as tests/support/auth.ts#loginAs signs in: the fields lost their placeholders.
  await page.getByLabel('Email', { exact: true }).fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(/\/app\//, { timeout: 60_000 });
  await helpers.settle();
  return { ctx, page, ...helpers };
}

function drive(page) {
  const settle = async () => {
    await page.waitForLoadState('networkidle');
    await page.waitForFunction(() => !document.querySelector('[class*="skeleton" i]'), null, { timeout: 30_000 });
    await page.waitForTimeout(800);
  };
  const tab = async (name) => {
    await page.getByRole('link', { name, exact: true }).click();
    await settle();
    await page.evaluate(() => window.scrollTo(0, 0));
  };
  const person = async (name) => {
    await page.locator('.person-pill-scroll').getByRole('button', { name: new RegExp(name) }).click();
    await settle();
  };
  const openExercise = async (name) => {
    await tab('Log');
    const backToPicker = page.getByRole('button', { name: '← Log' });
    if (await backToPicker.isVisible()) await backToPicker.click();
    await page.getByRole('button', { name, exact: true }).first().click();
    await page.getByRole('button', { name: /^(Log set|Enter a weight)/ }).waitFor(); // the second for somebody's first time
    await settle();
  };
  const logSet = async (weight, reps, { wait = true } = {}) => {
    const before = await page.getByText(/^Set \d+$/).count();
    for (const [label, value] of [['Weight (lb)', weight], ['Reps', reps]]) {
      const box = page.getByRole('textbox', { name: label });
      await box.fill(String(value));
      await box.press('Enter');
    }
    await page.getByRole('button', { name: /^Log set/ }).click();
    if (wait) await page.getByText(`Set ${before + 1}`, { exact: true }).waitFor();
  };
  // Marks a set of this workout as a warm-up, counted from the first one logged. The newest is listed first.
  const warmUp = async (number) => {
    const buttons = page.getByRole('button', { name: 'Warm-up', exact: true });
    await buttons.nth((await buttons.count()) - number).click();
    await settle();
  };
  // A bordered card, from its own top edge, cut off after `maxHeight` CSS px if it runs longer.
  //
  // A card that fits below the app's sticky chrome is centred there and shot as the app draws it.
  // Only a taller one gets the chrome demoted to static (or it paints over the card), because the
  // demotion leaves a stale page-wide hairline in Chromium's mobile emulation: the phone-width
  // weekly chart came out with its top 10px, the "4" and the tallest bars, under a line the app
  // never draws.
  // `heading` is its title, or the card itself where the title changes with what it shows.
  const card = async (heading, path, maxHeight) => {
    const el = typeof heading === 'string' || heading instanceof RegExp ? page.getByText(heading).first() : heading;
    await el.waitFor();
    const handle = await el.evaluateHandle((node) => {
      let target = node;
      while (target.parentElement && getComputedStyle(target).borderTopWidth === '0px') target = target.parentElement;
      return target;
    });
    // Centres the part that will be shot (the card can run on past maxHeight) in the space under
    // the chrome, when it fits there.
    const fits = await handle.evaluate((node, max) => {
      // At the top of the screen first: Trends' period control only sticks, under the app's own chrome,
      // once the page has scrolled to it.
      node.scrollIntoView({ block: 'start' });
      const chrome = Math.max(0, ...[...document.querySelectorAll('*')]
        .filter((e) => ['sticky', 'fixed'].includes(getComputedStyle(e).position) && !e.contains(node))
        .map((e) => e.getBoundingClientRect())
        .filter((box) => box.top < window.innerHeight / 3 && box.height < window.innerHeight / 3)
        .map((box) => box.bottom));
      const height = Math.min(node.getBoundingClientRect().height, max ?? Infinity);
      if (height > window.innerHeight - chrome) return false;
      window.scrollBy(0, node.getBoundingClientRect().top - (chrome + (window.innerHeight - chrome - height) / 2));
      return true;
    }, maxHeight);
    if (!fits) {
      await page.evaluate(() => {
        for (const e of document.querySelectorAll('*')) {
          const p = getComputedStyle(e).position;
          if (p === 'sticky' || p === 'fixed') e.style.position = 'static';
        }
      });
      await handle.evaluate((node) => node.scrollIntoView({ block: 'start' }));
    }
    await page.mouse.move(0, 0); // a pointer left over a chart leaves its hover tooltip in the shot
    await page.waitForTimeout(600);
    const box = await handle.boundingBox();
    const height = Math.min(box.height, maxHeight ?? box.height);
    // A fullPage capture lays the page out again at its full height, which moves the card out from
    // under a clip measured on screen, so only the card that cannot fit on screen uses one.
    await page.screenshot(fits
      ? { path, type: 'jpeg', quality: 88, clip: { x: box.x, y: box.y, width: box.width, height } }
      : { path, type: 'jpeg', quality: 88, fullPage: true, clip: { x: box.x, y: box.y + (await page.evaluate(() => window.scrollY)), width: box.width, height } });
    console.log(path);
  };
  return { settle, tab, person, openExercise, logSet, warmUp, card };
}

// A trainer logging a row for three clients in turn, seen on the second one's set. Clients are private on
// a new Pro account, so this is what the trainer's own phone shows, never a client's.
async function clients() {
  if (!FRONTEND.startsWith('http://localhost')) throw new Error('the clients scene makes clients up: local stack only');
  const ROW = 'Dumbbell Row';
  const CLIENTS = [['Chris', 45, 10], ['Priya', 25, 12], ['Marcus', 60, 8]];
  const s = await open(PHONE_UNDER_STATUS_BAR);
  const call = await apiFor(s.page);
  if ((await call('GET', '/api/people')).length > 1) throw new Error('this household already has clients: use a new one');
  const row = (await call('GET', '/api/exercises')).find((e) => e.name === ROW);
  const lastWeek = Date.now() - 7 * 86_400_000;
  for (const [name, weight, reps] of CLIENTS) {
    const client = await call('POST', '/api/people', { name });
    for (const n of [0, 1, 2]) {
      const clientLoggedAt = new Date(lastWeek + n * 120_000).toISOString();
      await call('POST', `/api/people/${client.id}/live-sets`, { exerciseId: row.id, weight, reps, clientLoggedAt, idempotencyKey: `clients-${client.id}-${n}` });
    }
  }
  await s.page.reload();
  await s.settle();
  // Two sets each, in turn: Marcus, Chris, Priya, and round again.
  const turn = [CLIENTS[2], CLIENTS[0], CLIENTS[1]];
  for (const [n, [name, weight, reps]] of [...turn, ...turn].entries()) {
    await s.person(name);
    if (n < turn.length) await s.openExercise(ROW); // the second time round, the client's exercise is still open
    await s.logSet(weight, reps);
  }
  await s.page.waitForTimeout(4000); // past the button's moment of "Set 2 logged", and a few seconds into the rest
  await s.settle();
  await s.page.evaluate(() => window.scrollTo(0, 0));
  const path = join(SHOTS, 'app-clients.jpg');
  await s.page.screenshot({ path, type: 'jpeg', quality: 88 });
  console.log(path);
  await s.ctx.close();
}

async function trends({ page, person, tab, card, settle }) {
  await person('Sam');
  await tab('Trends');
  await page.getByRole('button', { name: /Workouts$/ }).click();
  await card(page.getByTestId('activity-card'), join(SHOTS, 'app-trends-secondary.jpg'));
  await page.evaluate(() => window.scrollTo(0, 0));
  // Her squat's own page: the chart and its number, not the records under it.
  await page.locator('.trends-list').getByRole('button', { name: new RegExp(`^${EXERCISE}`) }).click();
  await settle();
  await card(page.getByTestId('exercise-progress'), join(SHOTS, 'app-trends-main.jpg'));
}

// Sam's "Muscles worked" card (2026-11-10). Bodies are drawn only while the account's muscle
// highlighter is on, and Sam is a woman: the body choice is device-local (never sent to the
// server), so it is made here through the About sheet's own switch and writes nothing.
async function muscles({ page, person, tab, openExercise, card }) {
  await person('Sam');
  await openExercise(EXERCISE);
  await page.getByRole('button', { name: /^About this exercise/ }).click();
  await page.getByRole('button', { name: 'Show a female body' }).click();
  await page.keyboard.press('Escape');
  await tab('Trends');
  await page.locator('.muscle-map-bodies').waitFor();
  // The list runs on under the bodies for 15 rows: the shot ends after the fifth.
  const max = await page.locator('[data-testid="muscle-map"]').evaluate((c) => {
    const rows = c.querySelectorAll('.muscle-map-row');
    const end = (rows[4].getBoundingClientRect().bottom + rows[5].getBoundingClientRect().top) / 2;
    return end - c.getBoundingClientRect().top;
  });
  await card(/^Muscles worked/, join(SHOTS, 'app-muscles.jpg'), max);
}

// The whole family mid-workout on the tablet: everyone else logs one set, so their rings are resting too.
async function ipad() {
  const RILEY = 'Riley';
  const OTHERS = [[RILEY, 'Dumbbell Row', [30, 12]], ['Jordan', 'Dumbbell Goblet Squat', [40, 12]], ['Sam', EXERCISE, [165, 5]]];
  const s = await open(TABLET);
  const call = await apiFor(s.page);
  const before = await call('GET', '/api/people');
  if (before.some((p) => p.name === RILEY)) throw new Error(`${RILEY} is already in this household`);
  await noneOpen(call, before);
  const riley = await call('POST', '/api/people', { name: RILEY });
  try {
    await s.page.reload();
    await s.settle();
    for (const [name, exercise, set] of OTHERS) {
      await s.person(name);
      await s.openExercise(exercise);
      await s.logSet(...set);
      const nice = s.page.getByRole('button', { name: 'Nice', exact: true }); // Riley's first set gets a card
      if (await nice.isVisible()) await nice.click();
    }
    await s.person('Alex');
    await s.openExercise(EXERCISE);
    for (const [w, r] of [...WARM_UPS, ...WORKING_SETS]) await s.logSet(w, r);
    for (const i of WARM_UPS.keys()) await s.warmUp(i + 1);
    await s.page.waitForTimeout(25_000); // the rest ring part-way round reads as mid-workout
    await s.settle();
    // Logging scrolls the page to reach the button.
    await s.page.evaluate(() => window.scrollTo(0, 0));
    await s.page.waitForTimeout(400);
    await s.page.screenshot({ path: join(SHOTS, 'device-ipad.jpg'), type: 'jpeg', quality: 88 });
    console.log('device-ipad.jpg');
  } finally {
    for (const [name, exercise] of [...OTHERS, ['Alex', EXERCISE]]) {
      await emptyWorkout(call, [...before, riley].find((p) => p.name === name), exercise);
    }
    await call('DELETE', `/api/people/${riley.id}`);
    await s.ctx.close();
  }
}

async function workout(figure) {
  await phoneAlone();
  // The log card comes from the same workout, at tablet and at phone width.
  await figureScenes(figure, '');
  // Taller than a phone: the card is a close-up of content, and at a phone's height the session bar
  // covers the second set.
  const figurePhone = await open({ ...FIGURE_PHONE, viewport: { width: 440, height: 1200 } });
  await figureScenes(figurePhone, '-phone');
  await figurePhone.card(figurePhone.page.getByRole('button', { name: 'Warm-up', exact: true }).first(), join(SHOTS, 'app-warmups.jpg'));
  await figurePhone.ctx.close();
}

async function phoneAlone() {
  const phone = await open(PHONE_UNDER_STATUS_BAR);
  await phone.person('Alex');
  await phone.openExercise(EXERCISE);
  for (const [w, r] of [WARM_UPS[0], ...WORKING_SETS]) await phone.logSet(w, r);
  await phone.warmUp(1);
  await phone.page.waitForTimeout(25_000); // the rest clock part-way
  await phone.settle();
  await phonePicture(phone);
}

// Saved for the website and for the app's sign-in page at once, so they are always the same picture.
async function phonePicture(phone) {
  await phone.page.evaluate(() => window.scrollTo(0, 0));
  await phone.page.waitForTimeout(400);
  const path = join(SHOTS, 'device-iphone.jpg');
  await phone.page.screenshot({ path, type: 'jpeg', quality: 88 });
  copyFileSync(path, SIGN_IN_PICTURE);
  console.log('device-iphone.jpg, and the sign-in page\'s copy');
  await phone.ctx.close();
}

async function figureScenes(f, suffix) {
  // Reloaded first: a page that warmed its cache before the tablet logged anything would show the
  // workout empty.
  await f.page.reload();
  await f.settle();
  await f.person('Alex');
  await f.openExercise(EXERCISE);
  await f.page.getByText('Set 2', { exact: true }).waitFor();
  await f.page.evaluate(() => window.scrollTo(0, 0));
  // The log screen's content and nothing above it: no logo, people or tabs. With them the card read
  // as a phone screen missing its bezel; without them it reads as a close-up, like the Trends cards.
  // From just under the sticky chrome (its hairline hangs 1px below it) down past the sets just
  // logged, since the sets card starts 17px under the Log set card: any margin there shows its top
  // edge. 24px either side of the cards, inside the frame.
  const crop = await f.page.getByText('Set 1', { exact: true }).evaluate((el) => {
    const bordered = (start) => {
      let card = start;
      while (card.parentElement && getComputedStyle(card).borderTopWidth === '0px') card = card.parentElement;
      return card.getBoundingClientRect();
    };
    return {
      top: document.querySelector('.app-chrome').getBoundingClientRect().bottom + 1,
      bottom: bordered(el).bottom + 24,
      left: Math.max(0, bordered(el).left - 24),
      right: Math.min(window.innerWidth, bordered(el).right + 24),
    };
  });
  await f.page.screenshot({
    path: join(SHOTS, `app-log${suffix}.jpg`), type: 'jpeg', quality: 88,
    clip: { x: crop.left, y: crop.top, width: crop.right - crop.left, height: Math.ceil(crop.bottom - crop.top) },
  });
  console.log(`app-log${suffix}.jpg`);

}

// What a routine can plan: a target and the next weight up, the exercises that can stand in for one, and the
// plates for a bar. Nothing is logged, and the routine is deleted after. Alex's last bench press was four
// sets at the target or better, which is what gets the offer.
async function plan() {
  const NAME = 'Push Day';
  const s = await open(PHONE_UNDER_STATUS_BAR);
  const call = await apiFor(s.page);
  const alex = (await call('GET', '/api/people')).find((p) => p.name === 'Alex');
  await noneOpen(call, [alex]);
  if ((await call('GET', `/api/people/${alex.id}/routines`)).some((r) => r.name === NAME)) throw new Error(`Alex already has a ${NAME}`);
  const catalog = await call('GET', '/api/exercises');
  const id = (name) => catalog.find((e) => e.name === name).id;
  const target = (targetWeight, targetReps, targetSetCount) => ({ targetWeight, targetReps, targetSetCount, targetUnit: 'lb' });
  const routine = await call('POST', `/api/people/${alex.id}/routines`, {
    name: NAME, family: false, routineType: 'standard',
    exercises: [
      { exerciseId: id('Barbell Bench Press'), ...target(172.5, 5, 4), alternatives: [
        { exerciseId: id('Dumbbell Bench Press'), note: 'No bench free' },
        { exerciseId: id('Push-up'), note: 'An easier day, or no equipment' },
      ] },
      { exerciseId: id('Barbell Overhead Press'), ...target(110, 6, 4) },
      { exerciseId: id('Dumbbell Lateral Raise'), ...target(25, 12, 3) },
      { exerciseId: id('Cable Tricep Pushdown'), ...target(60, 12, 3) },
    ].map((step) => ({ section: 'main', stepMode: 'until_done', ...step })),
  });
  const start = async (f) => {
    await f.page.reload();
    await f.settle();
    await f.person('Alex');
    await f.tab('Routines');
    await f.page.getByRole('button', { name: `Start ${NAME}`, exact: true }).click();
    await f.page.getByRole('button', { name: /^Log set/ }).waitFor();
    await f.settle();
    await f.page.evaluate(() => window.scrollTo(0, 0));
  };
  try {
    await start(s);
    await s.page.getByRole('button', { name: 'Swap', exact: false }).first().click();
    await s.page.getByRole('dialog').waitFor();
    await s.page.waitForTimeout(700);
    await s.page.screenshot({ path: join(SHOTS, 'app-swap.jpg'), type: 'jpeg', quality: 88 });
    console.log('app-swap.jpg');

    const f = await open(FIGURE_PHONE);
    await start(f);
    await f.card(f.page.getByText('Target', { exact: true }), join(SHOTS, 'app-target.jpg'));
    await f.openExercise('Barbell Deadlift'); // the most plates of any lift of Alex's
    await f.page.getByRole('button', { name: 'Show how-to video' }).first().click();
    await f.page.waitForTimeout(700);
    await f.page.locator('.load-bar-card').screenshot({ path: join(SHOTS, 'app-plates.jpg'), type: 'jpeg', quality: 88 });
    console.log('app-plates.jpg');
    await f.ctx.close();
  } finally {
    await call('DELETE', `/api/people/${alex.id}/routines/${routine.id}`);
    await s.ctx.close();
  }
}

// The family routine on the circuit's first step: one clock, each person's own target under their
// name. Ended and its review discarded afterwards, so nothing is logged and its workout ends empty.
async function routine() {
  const NAME = 'Saturday Circuit';
  // 62pt shorter than the phone: the frame's status bar takes the top 62pt of its 956, and the
  // page crops the image at the bottom to make room, which cut off the player's controls. At this
  // height the capture fills the screen under the bar exactly (800 x 1625).
  const s = await open(PHONE_UNDER_STATUS_BAR);
  await s.person('Alex');
  await s.tab('Routines');
  await s.page.getByTestId('routine-card').getByRole('button', { name: `Start ${NAME}`, exact: true }).click();
  const ask = s.page.getByRole('dialog', { name: "Who's doing this?" });
  for (const who of ['Sam', 'Jordan']) await ask.getByRole('checkbox', { name: who }).check();
  await ask.getByRole('button', { name: 'Start for 3' }).click();
  const player = s.page.getByRole('region', { name: 'Routine player' });
  try {
    await player.getByRole('heading', { name: 'Jump Rope' }).waitFor({ timeout: 30_000 });
    await player.getByRole('button', { name: 'Skip step', exact: true }).click();
    await player.getByRole('heading', { name: 'Kettlebell Swing' }).waitFor({ timeout: 30_000 });
    await s.page.waitForTimeout(6_000);
    await s.page.screenshot({ path: join(SHOTS, 'app-routine.jpg'), type: 'jpeg', quality: 88 });
    console.log('app-routine.jpg');
  } finally {
    await player.getByRole('button', { name: 'End', exact: true }).click();
    await s.page.getByRole('dialog', { name: `End ${NAME}?` }).getByRole('button', { name: 'End' }).click();
    const review = s.page.getByRole('region', { name: 'Routine review' });
    await review.getByRole('button', { name: 'Discard this routine' }).click();
    await s.page.getByRole('dialog', { name: 'Discard this routine?' }).getByRole('button', { name: 'Discard' }).click();
    await review.waitFor({ state: 'detached' });
    await s.page.waitForLoadState('networkidle');
    console.log('cleaned up: routine ended and its review discarded');
    await s.ctx.close();
  }
}

// Two sets logged with the network cut, so the app's own banner says what is waiting. The context
// is closed while still offline: the queued sets live only in this throwaway browser profile.
async function offline(scheme) {
  // A whole phone screen, framed on the page like the hero phone: "no signal in the basement" is a
  // story about the phone in your hand, and the banner sits at the top of its screen. As a cropped
  // card, the logo and tabs between the banner and the sets made it read as a phone missing its bezel.
  const s = await open(PHONE_UNDER_STATUS_BAR, scheme);
  await s.person('Alex');
  await s.openExercise('Barbell Deadlift');
  await s.ctx.setOffline(true);
  await s.logSet(290, 5, { wait: false });
  await s.page.getByText('Set 1', { exact: true }).waitFor();
  await s.logSet(290, 5, { wait: false });
  await s.page.getByText('2 waiting', { exact: true }).waitFor();
  await s.page.evaluate(() => window.scrollTo(0, 0));
  await s.page.mouse.move(0, 0);
  await s.page.waitForTimeout(12_000); // past "Set 2 logged", with the rest clock running
  const name = scheme === 'dark' ? 'app-offline-dark.jpg' : 'app-offline.jpg';
  await s.page.screenshot({ path: join(SHOTS, name), type: 'jpeg', quality: 88 });
  console.log(name);
  await s.ctx.close();
}

// The card a shared link unfurls into (iMessage, Slack, social): the homepage hero in miniature. The
// gym through one of the mark's circles, the phone over the dad's face (placed in the PHOTO's
// coordinates, as on the page), and the person switcher enlarged. The phone wears a bezel drawn here:
// warm near-black frame, a status band in the app header's white, and a drawn island. Never Apple's
// frame, which is licensed for the App Store only.
async function ogImage() {
  const data = (file, type) => `data:${type};base64,${readFileSync(file).toString('base64')}`;
  const lockup = data(new URL('../../frontend/src/assets/huddle-lockup-horizontal-onlight.svg', import.meta.url), 'image/svg+xml');
  const phone = data(join(SHOTS, 'device-iphone.jpg'), 'image/jpeg');
  const photo = data(join(ASSETS, 'photos/hero-row.jpg'), 'image/jpeg');
  const STAGE = { x: 318, y: 22, w: 880 }; // the whole photo; the circle and the phone follow it
  const DISC = { x: STAGE.x + 0.5 * STAGE.w, y: 315, r: 0.325 * STAGE.w };
  const SWITCHER = { x: 12, y: 3, w: 306, h: 52 }; // the person pills, in the capture's CSS pixels
  const k = 312 / SWITCHER.w;
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow:wght@500;700&display=block">
<style>
  * { margin: 0; box-sizing: border-box; }
  body { position: relative; width: 1200px; height: 630px; overflow: hidden; font-family: 'Barlow', sans-serif;
         background: linear-gradient(180deg, #fbf7ef 0%, #f4ecdf 100%); }
  i, .disc { position: absolute; border-radius: 50%; }
  .disc { left: ${DISC.x - DISC.r}px; top: ${DISC.y - DISC.r}px; width: ${2 * DISC.r}px; height: ${2 * DISC.r}px;
          background: linear-gradient(110deg, rgba(251, 197, 136, 0.3) 10%, rgba(251, 197, 136, 0) 60%),
                      url('${photo}') ${STAGE.x - DISC.x + DISC.r}px ${STAGE.y - DISC.y + DISC.r}px / ${STAGE.w}px auto no-repeat; }
  .copy { position: absolute; left: 60px; top: 0; bottom: 0; display: flex; flex-direction: column; justify-content: center; }
  .copy img { height: 58px; align-self: flex-start; margin-bottom: 34px; }
  h1 { color: #1c1b19; font-size: 80px; font-weight: 700; line-height: 0.98; letter-spacing: -0.028em; }
  em { font-style: normal; color: #b5542d; }
  .phone { position: absolute; left: 874px; top: 86px; width: 288px; padding: 9px; border-radius: 45px;
           background: linear-gradient(160deg, #33302b, #14130f);
           box-shadow: 0 30px 60px rgba(92, 48, 22, 0.36), 0 0 0 1px rgba(62, 58, 55, 0.25),
                       inset 0 0 0 1px rgba(255, 255, 255, 0.08); }
  .screen { position: relative; overflow: hidden; border-radius: 36px; padding-top: 26px; background: #fff; line-height: 0; }
  .screen img { width: 100%; }
  .island { position: absolute; top: 9px; left: 50%; transform: translateX(-50%); width: 80px; height: 22px;
            border-radius: 11px; background: #14130f; }
  .lift { position: absolute; left: 850px; top: 130px; width: 336px; height: ${SWITCHER.h * k + 8}px; border-radius: 40px;
          overflow: hidden; background: #faf9f7; box-shadow: 0 0 0 1px rgba(28, 27, 25, 0.06), 0 16px 32px rgba(70, 34, 14, 0.34); }
  .lift div { position: absolute; left: 12px; top: 4px; width: 312px; height: ${SWITCHER.h * k}px;
              background: url('${phone}') ${-SWITCHER.x * k}px ${-SWITCHER.y * k}px / ${440 * k}px auto no-repeat; }
</style>
<i style="left:478px;top:-40px;width:190px;height:190px;background:radial-gradient(circle at 34% 26%, #fbc588, #f0a052 78%)"></i>
<i style="left:1050px;top:470px;width:230px;height:230px;background:radial-gradient(circle at 34% 26%, #f79468, #e2673b 78%)"></i>
<i style="left:498px;top:520px;width:58px;height:58px;background:radial-gradient(circle at 34% 26%, #cf6d43, #a94a25 78%)"></i>
<div class="copy"><img src="${lockup}" alt=""><h1>One screen,<br><em>everyone’s</em><br>workout</h1></div>
<div class="disc"></div>
<div class="phone"><div class="screen"><span class="island"></span><img src="${phone}"></div></div>
<div class="lift"><div></div></div>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(ASSETS, OG_IMAGE) });
  console.log(OG_IMAGE);
  await page.close();
}
