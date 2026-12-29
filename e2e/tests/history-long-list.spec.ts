import { test, expect, type Locator, type Page } from '@playwright/test';
import { registerHousehold, setBillingPlan } from './support/auth';
import { allWorkouts } from './support/history';

// The workout block around a date header: its nearest `.history-block` ancestor.
const BLOCK = 'xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " history-block ")][1]';

// Resolves once the element has kept its position for three frames in a row (the same rule as the
// app's jumpAndSettle), and fails, rather than hanging, if it is still moving after 120 frames.
// Returns where it settled, and the viewport's height.
async function holdsStill(locator: Locator) {
  return locator.evaluate(
    (el) =>
      new Promise<{ top: number; bottom: number; viewport: number }>((resolve, reject) => {
        let last = Number.NaN;
        let still = 0;
        let frames = 0;
        const tick = () => {
          const top = el.getBoundingClientRect().top;
          still = Math.abs(top - last) < 1 ? still + 1 : 0;
          last = top;
          if (still >= 3) {
            const r = el.getBoundingClientRect();
            return resolve({ top: r.top, bottom: r.bottom, viewport: window.innerHeight });
          }
          if (++frames > 120) return reject(new Error(`still moving after ${frames} frames (top ${top}px)`));
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}

// A long History. It draws its newest workouts first and more as the list scrolls
// (useGrowingList.js), and each workout block carries `content-visibility: auto` (HistoryTab.jsx) so
// the browser skips styling and laying out the drawn blocks that are off screen.
//
// What only a real browser can show:
//   - the first page is all that is drawn, and scrolling really does draw the rest -- the unit test
//     fakes the IntersectionObserver, so only this proves the real one fires;
//   - the blocks really do carry `content-visibility`, so a refactor that drops the style fails
//     here, not on a phone;
//   - a long JUMP still lands where it should. An off-screen block that was never drawn has only its
//     estimated height, so Back from an exercise's page, or "Exercise history" on it, scrolls past
//     hundreds of estimates. That workout must end up on screen, clear of the sticky tab bar.
//
// What this guards is the OUTCOME, not how it's achieved. Before History's scroll-margin, a smooth
// scroll missed the target here by a whole workout (3/3). With the margin's slack it usually lands
// even when smooth, so this spec cannot tell the two apart; the instant jump is kept because it is
// exact even with a deliberately wrong 20px estimate (checked by hand, see HistoryTab.jsx). The
// "covered" check is proven: it fails with the scroll-margin removed.

const DAYS = 360;

function isoDay(offsetDays: number) {
  const d = new Date();
  d.setDate(d.getDate() - offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Matches utils/datetime.js#formatDayHeading for a day that is neither today nor yesterday.
function headerDay(offsetDays: number) {
  const d = new Date();
  d.setDate(d.getDate() - offsetDays);
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', ...(thisYear ? {} : { year: 'numeric' }) });
}

async function seedYear(page: Page, request: Parameters<typeof setBillingPlan>[0]) {
  const { apiUrl } = await (await request.get('/config.json')).json();
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const headers = { Authorization: `Bearer ${token}` };
  const personId = (await (await request.get(`${apiUrl}/api/people`, { headers })).json())[0].id;
  const rows: string[] = [];
  // Every other day for a year; one to three exercises a workout, so block heights vary the way a
  // real History's do. One set each, to keep the import cheap: on lower, under eight parallel
  // workers on a 5-DTU database, three sets each (~1,080 rows) took 62s to import alone. test.slow()
  // below covers what is left of that.
  for (let day = DAYS; day >= 2; day -= 2) {
    const names = ['Barbell Row', 'Barbell Bench Press', 'Barbell Back Squat'].slice(0, 1 + (day % 3));
    for (const name of names) rows.push(`${name},${isoDay(day)},12:00:00,${100 + (day % 40)},lb,5`);
  }
  const imported = await request.post(`${apiUrl}/api/people/${personId}/import`, {
    headers,
    data: { csv: `Exercise,Date,Time,Weight,Unit,Reps\n${rows.join('\n')}\n`, filename: 'year.csv' },
  });
  expect(imported.ok()).toBe(true);
}

test('a long History skips off-screen workouts and still lands a long jump on target', async ({ page, request }) => {
  test.slow(); // a year of History imported through lower's shared database
  const email = await registerHousehold(page, request, 'Long');
  await setBillingPlan(request, email, 'PLUS'); // a year back is outside Free's 90-day window
  await seedYear(page, request);
  await page.reload();
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.getByText(/lb\s?×/).first()).toBeVisible();

  // Every workout block skips rendering while off screen. The block is found by its class, not by
  // counting levels up from the date.
  const blockOf = (text: RegExp) => page.getByText(text).first().locator(BLOCK);
  const firstBlock = blockOf(new RegExp(`^${headerDay(2)}$`));
  await expect(firstBlock).toHaveCSS('content-visibility', 'auto');

  // Only the first page is drawn: 180 workouts are held, 40 are on the page.
  const edits = page.getByRole('button', { name: 'Edit', exact: true });
  await expect(edits).toHaveCount(40);

  // A workout ~10 months down: open its exercise's page, come back, then ask for that exercise's history.
  const target = 300;
  const targetHeader = page.getByText(new RegExp(`^${headerDay(target)}$`)).first();
  const targetBlock = targetHeader.locator(BLOCK);
  // Scrolled to, the way a person gets there: each time the end of the list comes near, more is
  // drawn, until the target exists.
  await expect(async () => {
    await page.getByTestId('history-more').scrollIntoViewIfNeeded({ timeout: 2000 });
    await expect(targetHeader).toBeAttached({ timeout: 1000 });
  }).toPass({ timeout: 30000 });
  // The target is in the last page, so by now every workout held is drawn, and nothing is left to
  // draw from.
  await expect(edits).toHaveCount(180);
  await expect(page.getByTestId('history-more')).toHaveCount(0);
  // Tap the target only once it holds still, the way a person does (#440). Scrolling to it draws
  // the blocks around it for the first time, and each one swaps its estimated height for its real
  // one a frame later. Safari has no scroll anchoring, so the button slides with them (60px in this
  // data). And in mobile WebKit, Playwright's own scroll (scrollIntoViewIfNeeded, or the one inside
  // click()) does not reach the page until the next input event -- the click itself. So the scroll,
  // the drawing and the slide all landed DURING the press: it pressed on the button and released
  // 60px further on, which is a click on the card around it, and nothing opened (4/40 locally, up
  // to 3/3 on lower). Scroll from inside the page instead, where it takes effect at once, wait for
  // the button to hold still, and only then click, with nothing left for click() to scroll.
  const options = targetBlock.getByRole('button', { name: 'View progress for Barbell Row' });
  await expect(async () => {
    await options.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const at = await holdsStill(options);
    expect(at.top >= 0 && at.bottom <= at.viewport, `settled partly off screen: ${JSON.stringify(at)}`).toBe(true);
  }).toPass({ timeout: 15000 });
  const left = await holdsStill(options);
  await options.click();
  await expect(page).toHaveURL(/\/app\/trends\/exercise\//);
  // Back is the same place: the same exercise in the same workout, as far down the screen as it was.
  await page.locator('#main-content').getByRole('button', { name: '← History' }).click();
  await expect(page).toHaveURL(/\/app\/history/);
  await expect(async () => {
    const back = await holdsStill(options);
    expect(Math.abs(back.top - left.top), `left at ${left.top}, back at ${back.top}`).toBeLessThan(3);
  }).toPass({ timeout: 15000 });

  await options.click();
  await allWorkouts(page).click();
  await expect(page.getByRole('button', { name: 'Stop filtering to Barbell Row' })).toBeVisible();

  // Wait for the smooth scroll to settle, then the workout must be on screen, near the top.
  await expect
    .poll(async () => {
      const a = await page.evaluate(() => window.scrollY);
      await page.waitForTimeout(400);
      return a === (await page.evaluate(() => window.scrollY));
    }, { timeout: 15000 })
    .toBe(true);
  await expect(targetHeader).toBeInViewport();
  // ...and not merely inside the viewport but actually visible: nothing (the sticky tab bar) painted
  // over it. `block: 'start'` without History's scroll-margin parked it right behind the chrome.
  const covered = await targetHeader.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + Math.min(20, r.width / 2), r.top + r.height / 2);
    return !(hit && (hit === el || el.contains(hit)));
  });
  expect(covered, 'the target workout is hidden behind the sticky chrome').toBe(false);
});

// A past workout's Done brings History back AT the workout just edited (1.5 test pass: it opened at
// the top with only the newest page drawn, so editing an old workout lost your place). The target is
// far past the first page, so this also proves the hand-over draws the list through it first.
test('Done after editing an old workout returns to that workout', async ({ page, request }) => {
  test.slow(); // a year of History imported through lower's shared database
  const email = await registerHousehold(page, request, 'Revisit');
  await setBillingPlan(request, email, 'PLUS'); // a year back is outside Free's 90-day window
  await seedYear(page, request);
  await page.reload();
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.getByText(/lb\s?×/).first()).toBeVisible();

  const target = 300;
  const targetHeader = page.getByText(new RegExp(`^${headerDay(target)}$`)).first();
  const targetBlock = targetHeader.locator(BLOCK);
  await expect(async () => {
    await page.getByTestId('history-more').scrollIntoViewIfNeeded({ timeout: 2000 });
    await expect(targetHeader).toBeAttached({ timeout: 1000 });
  }).toPass({ timeout: 30000 });
  // Tap only once it holds still -- see the test above for why (#440).
  const edit = targetBlock.getByRole('button', { name: 'Edit', exact: true });
  await expect(async () => {
    await edit.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const at = await holdsStill(edit);
    expect(at.top >= 0 && at.bottom <= at.viewport, `settled partly off screen: ${JSON.stringify(at)}`).toBe(true);
  }).toPass({ timeout: 15000 });
  await edit.click();

  await expect(page).toHaveURL(/\/app\/log$/);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/history$/);

  // Back on History, at that workout: on screen once it settles, and not behind the sticky chrome.
  await expect(async () => {
    const at = await holdsStill(targetHeader);
    expect(at.top >= 0 && at.bottom <= at.viewport, `not back on screen: ${JSON.stringify(at)}`).toBe(true);
  }).toPass({ timeout: 15000 });
  const covered = await targetHeader.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + Math.min(20, r.width / 2), r.top + r.height / 2);
    return !(hit && (hit === el || el.contains(hit)));
  });
  expect(covered, 'the edited workout is hidden behind the sticky chrome').toBe(false);
});
