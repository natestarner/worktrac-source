import { test, expect } from '@playwright/test';
import { registerHousehold, setBillingPlan } from './support/auth';
import { pickExercise, logSetAt as logSet } from './support/exercises';
import { activityCard, activityMetric, activityTotal, exerciseMetric, exerciseRecord, openExerciseTrends, openTrends } from './support/trends';

// Trends: the chart that leads it, the calendar, the exercises, and an exercise's own page.
//
// Two locator hazards: an exercise's name is on several screens and more than once on this one, and getByText is
// case-insensitive SUBSTRING matching. Everything here goes through a role and name or a scoped container.

// The header's account-holder dropdown trigger shows the primary person's name too, so scope
// person switching to the pill row (see multi-person.spec.ts's identical note).
function personPill(page, name: string) {
  return page.locator('.person-pill-scroll').getByRole('button', { name: new RegExp(name) });
}

test.describe('Trends analytics', () => {
  test('the chart, the calendar and an exercise\'s page all render real data', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');

    // 225x1 is the top weight but 185x8 is the better estimated 1RM and the better set volume.
    // That divergence is the entire reason there are five ways to draw a lift.
    await pickExercise(page, 'Barbell Bench Press');
    await logSet(page, 135, 10);
    await logSet(page, 225, 1);
    await logSet(page, 185, 8);

    await openTrends(page);

    // --- The chart that leads. Each tile carries its own total, and tapping one draws it. ---
    await expect(activityTotal(page)).toHaveText('1 workout');
    await expect(activityCard(page).getByText(/^First workout /)).toBeVisible();
    for (const [label, total] of [['Workouts', '1 '], ['Sets', '3 '], ['Reps', '19 '], ['Time', '0 min ']]) {
      await expect(activityMetric(page, label)).toHaveAccessibleName(`${total}${label}`);
    }
    await activityMetric(page, 'Volume').click();
    await expect(activityTotal(page)).toHaveText('3,055 lb');
    await activityMetric(page, 'Sets').click();
    await expect(activityTotal(page)).toHaveText('3 sets');
    await expect(activityMetric(page, 'Sets')).toHaveAttribute('aria-pressed', 'true');

    // --- The calendar ---
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    await expect(page.getByText('1 active day')).toBeVisible();
    const todayCell = page.getByTestId(`heat-${todayKey}`);
    await expect(todayCell).toHaveAttribute('data-level', '1'); // 3 sets -> level 1
    await todayCell.click();
    await expect(page.getByText(/3 sets across 1 workout/)).toBeVisible();

    // --- The exercise's page. A new household is on Free, whose records cover 90 days and say so. ---
    await openExerciseTrends(page, 'Barbell Bench Press');
    await expect(page.getByTestId('exercise-figure')).toHaveText('234.3 lb est. 1RM');
    await expect(page.getByRole('heading', { name: 'Records · last 90 days' })).toBeVisible();
    // 185x8 estimates to ~234 lb and beats the 225x1 single, so these two rows genuinely disagree.
    await expect(exerciseRecord(page, 'Best est. 1RM')).toContainText('185 lb × 8');
    await expect(exerciseRecord(page, 'Heaviest weight')).toContainText('225 lb');
    // 185 x 8 = 1480 beats 135 x 10 = 1350 and 225 x 1 = 225.
    await expect(exerciseRecord(page, 'Best set volume')).toContainText('1,480 lb');
    // Three rep counts, so the row that says what to load for each is here.
    await expect(page.getByTestId('rep-bests').getByRole('listitem')).toHaveText([/^1 rep 225/, /^8 reps 185/, /^10 reps 135/]);

    await exerciseMetric(page, 'Top weight').click();
    await expect(page.getByTestId('exercise-figure')).toHaveText('225 lb top weight');
    await exerciseMetric(page, 'Reps').click();
    await expect(page.getByTestId('exercise-figure')).toHaveText('19 reps in total');
  });

  // What Nate asked of the control: on a phone, something visible changes when it is tapped.
  test('the period stays in view as the page scrolls, and carries over to an exercise', async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await registerHousehold(page, request, 'Nate');
    await pickExercise(page, 'Barbell Bench Press');
    await logSet(page, 185, 8);
    await openTrends(page);

    const period = page.getByRole('group', { name: 'Time range' });
    await page.getByTestId('muscle-map').scrollIntoViewIfNeeded();
    await expect(period).toBeInViewport({ ratio: 1 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await period.getByRole('button', { name: '4 weeks' }).click();
    await expect(page.getByRole('heading', { name: /^Your exercises · last 4 weeks$/ })).toBeAttached();

    await page.locator('.trends-list').getByRole('button', { name: /^Barbell Bench Press/ }).click();
    await expect(period.getByRole('button', { name: '4 weeks' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('a bar, a record and a workout open their days in History, and Back returns to the same place', async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await registerHousehold(page, request, 'Nate');
    await pickExercise(page, 'Barbell Bench Press');
    await logSet(page, 185, 8);
    await openTrends(page);

    await activityCard(page).getByRole('button', { name: /^This week 1 workout/ }).click();
    await expect(page).toHaveURL(/\/app\/history/);
    await expect(page.locator('#main-content').getByText('Barbell Bench Press')).toBeVisible();
    await page.getByRole('button', { name: /Back to Trends/ }).click();
    await expect(activityCard(page)).toBeVisible();

    await openExerciseTrends(page, 'Barbell Bench Press');
    await exerciseRecord(page, 'Heaviest weight').scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    await exerciseRecord(page, 'Heaviest weight').click();
    await page.getByRole('button', { name: /Back to Barbell Bench Press/ }).click();
    await expect(page).toHaveURL(/\/app\/trends\/exercise\//);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
    await page.getByRole('button', { name: /Trends$/ }).click();
    await expect(page).toHaveURL(/\/app\/trends$/);
  });

  // An exercise's page has no way to another one (Nate, 2026-12-30), so the list has to be there on the way Back.
  test('Back from an exercise picked out of the whole list opens the list where it was', async ({ page, request }) => {
    const email = await registerHousehold(page, request, 'Nate');
    await setBillingPlan(request, email, 'PLUS'); // an import is Plus
    const names = ['Barbell Bench Press', 'Barbell Back Squat', 'Pull-up', 'Push-up', 'Plank', 'Air Squat', 'Arnold Press', 'Air Bike', 'Glute Bridge', 'Back Extension', 'Ab Wheel Rollout', 'Archer Push-up'];
    const day = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
    const { apiUrl } = await (await request.get('/config.json')).json();
    const headers = { Authorization: `Bearer ${await page.evaluate(() => localStorage.getItem('workout-tracker-token'))}` };
    const personId = (await (await request.get(`${apiUrl}/api/people`, { headers })).json())[0].id;
    const csv = `Exercise,Date,Time,Weight,Unit,Reps\n${names.map((name, i) => `${name},${day},12:${10 + i}:00,50,lb,5`).join('\n')}\n`;
    const imported = await request.post(`${apiUrl}/api/people/${personId}/import`, { headers, data: { csv, filename: 'day.csv' } });
    expect(imported.ok(), await imported.text()).toBe(true);
    await page.setViewportSize({ width: 390, height: 700 });
    await page.reload();
    await openTrends(page);

    await page.getByRole('button', { name: /^All \d+ exercises$/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Your exercises' });
    await sheet.getByRole('button').last().scrollIntoViewIfNeeded();
    const scrolled = () => sheet.evaluate((el) => el.scrollTop);
    const place = await scrolled();
    expect(place).toBeGreaterThan(100);
    await sheet.getByRole('button').last().click();
    await expect(page).toHaveURL(/\/app\/trends\/exercise\//);
    await expect(page.locator('.exercise-head button')).toHaveCount(0);

    await page.getByRole('button', { name: '← Trends' }).click();
    await expect(sheet).toBeVisible();
    await expect.poll(scrolled).toBe(place);
    // The browser's Back closes it, and it stays closed.
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/trends$/);
    await page.reload();
    await expect(page.getByRole('button', { name: /^All \d+ exercises$/ })).toBeVisible();
    await expect(sheet).toHaveCount(0);
  });

  test('a muscle lists the exercises that worked it', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');
    await pickExercise(page, 'Barbell Bench Press');
    await logSet(page, 185, 8);
    await openTrends(page);
    await page.getByRole('list', { name: 'Sets per muscle' }).getByRole('button', { name: 'Triceps' }).click();
    const sheet = page.getByRole('dialog', { name: 'Triceps' });
    await expect(sheet.getByText('0.5 sets · last 90 days')).toBeVisible();
    await sheet.getByRole('button', { name: /^Barbell Bench Press/ }).click();
    await expect(page).toHaveURL(/\/app\/trends\/exercise\//);
    await expect(sheet).toHaveCount(0);
  });

  // Every chart on this tab answers a question that LOOKS obvious and isn't: most of all the line, whose
  // dots are one per workout (not per day) and whose meaning changes with the metric picked, two of whose
  // five options are totals rather than a best set.
  test('every chart has a "?" that explains its own datapoints in plain English', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');
    await pickExercise(page, 'Barbell Bench Press');
    await logSet(page, 225, 1);
    await logSet(page, 185, 8);
    await openTrends(page);

    const sheet = page.getByRole('dialog');
    async function open(label: string) {
      await page.getByRole('button', { name: label }).click();
      await expect(sheet).toBeVisible();
      return sheet;
    }
    async function close() {
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
    }

    // The calendar says it ignores the period, which every other card follows.
    await expect(await open('What your calendar shows')).toContainText(/always the last 6 months/);
    // The X is the visible way out (Escape is the keyboard one).
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);

    // The chart opens on Workouts, and its explanation follows the tile picked.
    await expect(await open('What the activity chart shows')).toContainText(/Separate workouts are counted/);
    await close();
    await activityMetric(page, 'Volume').click();
    await expect(await open('What the activity chart shows')).toContainText(/Volume is weight × reps/);
    await expect(sheet).not.toContainText(/Separate workouts are counted/);
    await close();

    await openExerciseTrends(page, 'Barbell Bench Press');
    await expect(page.getByText(/One dot per workout/)).toBeHidden();
    await expect(await open('What the progress chart shows')).toContainText(/One dot per workout/);
    await expect(sheet).toContainText(/Two workouts in the same day give you two dots/);
    // What a 1RM is comes first (Nate, 2026-12-30: the name stays, and its "?" says what it means).
    await expect(sheet).toContainText(/Your 1RM \(one-rep max\) is the most weight you could lift once\. Huddle estimates it .* Epley formula/);
    // The PR rule the chart gives no other clue about: a dot is judged on one measure whatever is drawn, so
    // it need not be the high point. It must NOT be described as an estimated 1RM: that measure is a rep
    // count for a bodyweight exercise and seconds for a hold (StatsService#comparableValue).
    await expect(sheet).toContainText(/not always the highest point on this chart/);
    await expect(sheet).toContainText(/rep count for a bodyweight exercise/);
    await close();

    // A TOTAL has to say so: reading "Volume" as a best set is the misunderstanding this exists to prevent.
    await exerciseMetric(page, 'Volume').click();
    await expect(await open('What the progress chart shows')).toContainText(/all your sets of this exercise, not just one/);
    await expect(sheet).not.toContainText(/one-rep max/);
    await close();
    await exerciseMetric(page, 'Top weight').click();
    await expect(await open('What the progress chart shows')).toContainText(/heaviest weight you touched that workout/);
    await close();
  });

  // Only a real browser can prove either half of this: jsdom lays nothing out, so scrollWidth is
  // hardcoded to 0 and there is no real scroll position to assert on (ConsistencyHeatmap.test.jsx
  // covers the two mechanisms -- the sticky style and the effect's assignment -- in isolation).
  test('the consistency grid opens scrolled to the most recent days, with weekday labels pinned', async ({ page, request }) => {
    // 390px is an iPhone in portrait, narrow enough that the fixed 26-week grid overflows its
    // card -- the scrolling this feature exists to improve.
    await page.setViewportSize({ width: 390, height: 844 });
    await registerHousehold(page, request, 'Nate');

    await pickExercise(page, 'Barbell Bench Press');
    await logSet(page, 185, 8);

    await openTrends(page);
    await expect(page.getByTestId('consistency-grid')).toBeVisible();

    const scrollContainer = page.getByTestId('consistency-scroll');
    const { scrollLeft, scrollWidth, clientWidth } = await scrollContainer.evaluate((el) => ({
      scrollLeft: el.scrollLeft,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));

    // Sanity check first: if the grid doesn't actually overflow at this width, the rest of this
    // test would pass no matter what the scroll position is.
    expect(scrollWidth, 'the grid should overflow its container at 390px').toBeGreaterThan(clientWidth);
    // It should have opened scrolled to its end -- today's column -- not its start (26 weeks ago).
    expect(scrollLeft).toBeGreaterThanOrEqual(scrollWidth - clientWidth - 1);

    // Now prove the weekday labels are pinned to the CONTAINER, not the page: scrolled all the
    // way to the end, "Mon" must still sit at the container's left edge rather than having
    // scrolled off with the earliest weeks.
    const containerBox = (await scrollContainer.boundingBox())!;
    const mondayLabel = page.getByTestId('consistency-day-labels').getByText('Mon', { exact: true });
    const labelBox = (await mondayLabel.boundingBox())!;
    expect(labelBox.x, 'the weekday label scrolled away with the oldest weeks').toBeGreaterThanOrEqual(containerBox.x - 1);
    expect(labelBox.x, 'the weekday label is not pinned near the left edge').toBeLessThanOrEqual(containerBox.x + 30);

    // ...and no month label is left half under that pinned column. Scrolled to today, the oldest
    // visible month's label used to start under it and read as a fragment ("ul" for Jul). Every
    // label drawn must start at or right of the weekday column's right edge -- at the opening
    // scroll position and back at the start.
    const dayLabels = page.getByTestId('consistency-day-labels');
    const monthLabels = page.getByTestId('consistency-month-label');
    async function expectNoMonthLabelUnderWeekdays(where: string) {
      const pinned = (await dayLabels.boundingBox())!;
      const pinnedRight = pinned.x + pinned.width;
      await expect(monthLabels.first(), `no month label shown at all (${where})`).toBeVisible();
      for (const box of await monthLabels.evaluateAll((els) => els.map((e) => ({ text: e.textContent, x: e.getBoundingClientRect().x })))) {
        expect(box.x, `"${box.text}" starts under the weekday labels (${where})`).toBeGreaterThanOrEqual(pinnedRight - 0.5);
      }
    }
    await expectNoMonthLabelUnderWeekdays('opened at today');
    await scrollContainer.evaluate((el) => { el.scrollLeft = 0; });
    // Column 0 is clear at the start, so its month is back.
    await expect.poll(() => monthLabels.count()).toBeGreaterThan(0);
    await expectNoMonthLabelUnderWeekdays('scrolled back to the start');
  });

  // Only a real browser can prove this: jsdom computes no layout. On a phone every "?" opens a
  // bottom sheet that sits wholly on screen (#441: the anchored panel it replaced landed over other
  // controls and could run off the edge).
  test('a "?" opens a sheet that sits fully on screen on a phone', async ({ page, request }) => {
    // 390px is an iPhone in portrait.
    await page.setViewportSize({ width: 390, height: 844 });
    await registerHousehold(page, request, 'Nate');

    await pickExercise(page, 'Barbell Bench Press');
    await logSet(page, 185, 8);

    await openTrends(page);
    await expect(page.getByTestId('consistency-grid')).toBeVisible();

    const labels = [
      'What your calendar shows',
      'What the activity chart shows',
      'What the changes beside your exercises mean',
      'What the muscle map counts',
    ];

    for (const label of labels) {
      const trigger = page.getByRole('button', { name: label });
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();

      const sheet = page.getByRole('dialog');
      await expect(sheet).toBeVisible();
      // Measure only once the entrance animation has finished: until its first frame paints, the
      // sheet sits a full sheet-height below where it settles (e2e-tests.md, "Locator gotchas").
      await expect
        .poll(() => sheet.evaluate((el) => el.getAnimations().length === 0 && getComputedStyle(el).transform === 'none'))
        .toBe(true);
      const box = (await sheet.boundingBox())!;
      expect(box.x, `${label}: sheet runs off the left edge`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${label}: sheet runs off the right edge`).toBeLessThanOrEqual(390.5);
      expect(box.y, `${label}: sheet runs off the top`).toBeGreaterThanOrEqual(0);
      // A bottom sheet: anchored to the bottom of the screen, not hung from the "?".
      expect(Math.round(box.y + box.height), `${label}: not a bottom sheet`).toBeGreaterThanOrEqual(843);

      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
    }
  });

  // Only a real browser can prove this: jsdom lays nothing out. Five tiles, a number over a name, on two
  // screens. They may wrap on a narrow phone, which reads fine. What must never happen is a label wider than
  // its own tile, painting over its neighbour, or a tile, the "?" or the chart past the card's edge.
  //
  // ⚠️ Measured against the CARD, not the viewport: the first version of this passed while the "?" sat outside
  // the card's border. And under 2px of extra letter-spacing, not at the runner's own font, which is a
  // different font on every platform. Don't stress by naming a "wide" font: "Times New Roman" is narrower
  // than the Windows default. 320px is measured as it comes: the widest labels leave no such margin there.
  for (const width of [320, 375, 430]) {
    test(`the numbers under both charts stay inside their card at ${width}px`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 900 });
      await registerHousehold(page, request, 'Nate');
      await pickExercise(page, 'Barbell Bench Press');
      await logSet(page, 185, 8);

      async function expectInside(testId: string) {
        const card = page.getByTestId(testId);
        await expect(card).toBeVisible();
        if (width > 320) await page.addStyleTag({ content: '.seg-item { letter-spacing: 2px !important; }' });
        const spills = await card.evaluate((el) => {
          const edge = el.getBoundingClientRect();
          // The strip of bars is wider than its window on purpose, and clipped by it.
          const parts = [...el.querySelectorAll('button, p, h2, .activity-strip, .exercise-line')].filter((e) => !e.closest('.activity-strip') || e.matches('.activity-strip'));
          const out = parts.filter((e) => e.getBoundingClientRect().right > edge.right + 0.5 || e.getBoundingClientRect().left < edge.left - 0.5);
          const cut = [...el.querySelectorAll('.metric-tiles button')].filter((e) => e.scrollWidth > e.clientWidth + 1);
          return [...out, ...cut].map((e) => e.textContent);
        });
        expect(spills, `${testId} at ${width}px`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      }
      await openTrends(page);
      await expectInside('activity-card');
      await openExerciseTrends(page, 'Barbell Bench Press');
      await expectInside('exercise-progress');
    });

    // "1,305 lb volume per workout" took two lines and the other four measures one, so the chart jumped with every
    // tap on Volume (Nate, 2026-12-28).
    // Letters set wider, as in a wide font, send some of the words below their number; the chart stays then too.
    for (const spacing of ['0', '2px']) {
      test(`the chart stays where it is whichever number is tapped at ${width}px, letters ${spacing} apart`, async ({ page, request }) => {
        await page.setViewportSize({ width, height: 900 });
        await registerHousehold(page, request, 'Nate');
        await pickExercise(page, 'Leg Press');
        await logSet(page, 1207.5, 12);
        await openExerciseTrends(page, 'Leg Press');

        const card = page.getByTestId('exercise-progress');
        await expect(card.locator('.exercise-line')).toBeVisible();
        if (spacing !== '0') await page.addStyleTag({ content: `.trends-figure, .trends-figure small { letter-spacing: ${spacing} !important; }` });
        // Within the card, so neither a scroll nor the rest of the page counts.
        const chartAt = () =>
          card.evaluate((el) => el.querySelector('.exercise-line')!.getBoundingClientRect().top - el.getBoundingClientRect().top);
        const first = await chartAt();
        const tiles = page.getByRole('group', { name: 'Exercise metric' }).getByRole('button');
        await expect(tiles).toHaveCount(5);
        for (const tile of await tiles.all()) {
          await tile.click();
          await expect(tile).toHaveAttribute('aria-pressed', 'true');
          expect(await chartAt(), await page.getByTestId('exercise-figure').innerText()).toBeCloseTo(first, 0);
        }
        await expect(page.getByTestId('exercise-figure')).toHaveText('12 reps in total');
      });
    }
  }

  test('a bodyweight-only lift is reps throughout, not a column of zeros', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');
    await pickExercise(page, 'Chin-up');
    await logSet(page, 0, 12);
    await openExerciseTrends(page, 'Chin-up');

    await expect(page.getByTestId('exercise-figure')).toHaveText('12 reps in one set');
    // Session volume for an unloaded exercise is total reps, not a hidden 0 lb.
    await expect(exerciseRecord(page, 'Most reps in a set')).toContainText('12 reps');
    await expect(exerciseRecord(page, 'Most reps in a workout')).toContainText('12 reps');
    // Every weight record is meaningless at weight 0 (StatsService#comparableLb), the est. 1RM included.
    await expect(page.getByTestId('exercise-records').getByRole('listitem')).toHaveCount(2);
    await expect(page.getByRole('group', { name: 'Exercise metric' }).getByRole('button')).toHaveText([/Most reps$/, /Total reps$/]);
    await expect(page.locator('.trends-page')).not.toContainText(/\b0 lb/);
  });

  test('somebody new is told so, and it goes with the first set', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');

    // A brand-new person with nothing logged gets the onboarding copy.
    await openTrends(page);
    await expect(page.getByRole('heading', { name: 'Your first week' })).toBeVisible();

    await page.getByRole('link', { name: 'Log' }).click();
    await pickExercise(page, 'Barbell Back Squat');
    await logSet(page, 135, 5);

    await openTrends(page);
    await expect(page.getByRole('heading', { name: 'Your first week' })).toBeHidden();
    await expect(page.getByTestId('consistency-grid')).toBeVisible();
  });

  test('each person keeps their own Trends metric selections', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');

    await pickExercise(page, 'Barbell Bench Press');
    await logSet(page, 135, 5);

    await page.getByRole('button', { name: '+ Add person' }).click();
    await page.getByPlaceholder('Name', { exact: true }).fill('Sam');
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();

    // Sam is auto-selected on add. Back to Nate to draw something other than workouts.
    await personPill(page, 'Nate').click();
    await openTrends(page);
    await activityMetric(page, 'Sets').click();
    await expect(activityTotal(page)).toHaveText('1 set');

    // Sam resumes their own last tab (Log), so navigate to Trends explicitly. Sam has no data,
    // and crucially must NOT inherit Nate's 'Sets' choice as if it were a shared global.
    await personPill(page, 'Sam').click();
    await openTrends(page);
    await expect(page.getByRole('heading', { name: 'Sam’s first week' })).toBeVisible();

    // Back to Nate: still on Sets.
    await personPill(page, 'Nate').click();
    await expect(activityTotal(page)).toHaveText('1 set');
  });
});
