import { test, expect } from '@playwright/test';
import { registerHousehold, setBillingPlan } from './support/auth';
import { logSetAt, pickExercise, prCelebration, tapLogSet, logSetButton } from './support/exercises';
import { expectEditingPastWorkout, openLogPastWorkout, pickWorkoutDay } from './support/history';

// Tags an exercise via its Customize modal, one tag at a time. Submits via the "New tag"
// input's own Enter handler rather than its "Add" button -- ConfigureExerciseModal has a SECOND
// "Add" button (setup fields) once any exist, so Enter is the unambiguous way in (see
// admin.spec.ts's identical note for the setup-fields "Add" button).
async function tagExercise(page, tagName: string) {
  await page.getByRole('button', { name: 'Customize this exercise' }).click();
  await page.getByPlaceholder('New tag').fill(tagName);
  await page.getByPlaceholder('New tag').press('Enter');
  await expect(page.getByRole('dialog').getByRole('button', { name: tagName, exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
}

async function logSetAndDismissCelebration(page) {
  await tapLogSet(page);
  await expect(prCelebration(page)).toBeVisible();
  await prCelebration(page).click({ force: true }); // dismiss (scrim click)
}

// The PRs board's sort: a round button beside the search, and the sheet it opens.
async function sortBoard(page, choice: string) {
  await page.getByRole('button', { name: /^Sort: / }).click();
  await page.getByRole('dialog', { name: 'Sort PRs' }).getByRole('button', { name: choice, exact: true }).click();
  await expect(page.getByRole('button', { name: `Sort: ${choice}`, exact: true })).toBeVisible();
}

// Covers requirements 2-5 from the History/PRs search-and-tag redesign: tags show and filter both
// tabs, History marks which sets were PRs at the time, tapping an exercise name in History filters
// to it, and every filter clears on navigate-away (and survives a reload precisely because it was
// never there to begin with).
test.describe('History and PRs: tags, PR markers, and click-to-filter', () => {
  test('tag chips filter both tabs, History marks PRs, and click-to-filter narrows and clears', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');

    await pickExercise(page, 'Barbell Bench Press');
    await tagExercise(page, 'Push');
    await logSetAndDismissCelebration(page);

    await page.getByRole('button', { name: '← Log' }).click();
    await pickExercise(page, 'Barbell Back Squat');
    await tagExercise(page, 'Legs');
    await logSetAndDismissCelebration(page);

    // --- History: tag chips, PR markers, search, tag filter, click-to-filter ---
    await page.getByRole('link', { name: 'History' }).click();
    await expect(page.getByText('Today')).toBeVisible();

    // Each set logged was the exercise's first-ever, so both are marked as a PR.
    await expect(page.getByTitle('Personal record')).toHaveCount(2);

    // Tag filter chips are built from what's actually on screen, not the full account vocabulary.
    const pushFilterChip = page.getByRole('button', { name: 'Push', exact: true });
    const legsFilterChip = page.getByRole('button', { name: 'Legs', exact: true });
    await expect(pushFilterChip).toBeVisible();
    await expect(legsFilterChip).toBeVisible();

    // Search narrows to the matching exercise only.
    await page.getByLabel('Search exercises').fill('squat');
    await expect(page.locator('#main-content').getByText('Barbell Back Squat')).toBeVisible();
    await expect(page.locator('#main-content').getByText('Barbell Bench Press')).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear all' }).click();
    await expect(page.locator('#main-content').getByText('Barbell Bench Press')).toBeVisible();

    // Tag filter narrows the same way.
    await legsFilterChip.click();
    await expect(page.locator('#main-content').getByText('Barbell Back Squat')).toBeVisible();
    await expect(page.locator('#main-content').getByText('Barbell Bench Press')).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear all' }).click();

    // Clicking an exercise name offers both destinations rather than jumping straight to one
    // (requirement 4), mirroring PRsTab's identical row chooser below.
    await page.getByRole('button', { name: 'View options for Barbell Bench Press' }).click();
    await page.getByRole('button', { name: 'View this exercise’s history' }).click();
    await expect(page.getByRole('button', { name: 'Stop filtering to Barbell Bench Press' })).toBeVisible();
    // "Barbell Bench Press" now also matches the active-filter pill itself, not just the row --
    // assert via the unambiguous row link instead of plain text.
    await expect(page.getByRole('button', { name: 'View options for Barbell Bench Press' })).toBeVisible();
    await expect(page.locator('#main-content').getByText('Barbell Back Squat')).toHaveCount(0);

    // --- Requirement 5: navigating away and back clears the filter ---
    // The currently-selected exercise (Squat) is still selected in AppStateContext, so the "Log"
    // nav link lands directly on its detail screen (with its own "View exercise history" link, which
    // also contains "Barbell Back Squat" text) -- wait for each route to fully settle before
    // asserting so that screen's DOM can't still be present when History's is queried.
    await page.getByRole('link', { name: 'Log' }).click();
    await expect(page).toHaveURL(/\/app\/log/);
    await page.getByRole('link', { name: 'History' }).click();
    await expect(page).toHaveURL(/\/app\/history/);
    await expect(page.getByRole('button', { name: 'Stop filtering to Barbell Bench Press' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'View options for Barbell Back Squat' })).toBeVisible();

    // --- PRs tab: tag chip + tapping a row jumps to History pre-filtered ---
    await page.getByRole('link', { name: 'PRs' }).click();
    await expect(page.locator('#main-content').getByText('Barbell Back Squat')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Legs', exact: true })).toBeVisible();

    // A row now offers both destinations rather than jumping straight to History -- a record leads
    // two useful places and neither is obviously the default.
    await page.locator('#main-content').getByText('Barbell Back Squat').click();
    await page.getByRole('button', { name: 'View this exercise’s history' }).click();
    await expect(page).toHaveURL(/\/app\/history/);
    await expect(page.getByRole('button', { name: 'Stop filtering to Barbell Back Squat' })).toBeVisible();
    await expect(page.locator('#main-content').getByText('Barbell Bench Press')).toHaveCount(0);
  });

  // History's row chooser offers the identical second destination PRsTab's does. The scroll-into-
  // view assertion itself is covered by the PR-row version of this test just below; this one only
  // needs to prove History's own chevron-marked row reaches Trends with the right exercise seeded.
  test('a History row can jump to that exercise\'s progress chart too', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');

    await pickExercise(page, 'Barbell Back Squat');
    await logSetAt(page, 225, 5);
    await page.getByRole('link', { name: 'History' }).click();
    await expect(page.locator('#main-content').getByText('Barbell Back Squat')).toBeVisible();

    await page.getByRole('button', { name: 'View options for Barbell Back Squat' }).click();
    await page.getByRole('button', { name: 'View progress' }).click();

    await expect(page).toHaveURL(/\/app\/trends/);
    await expect(page.locator('.exercise-select', { hasText: 'Barbell Back Squat' })).toBeVisible();
  });

  // The other half of that chooser. Landing on Trends is not enough: the exercise has to be
  // SELECTED and the section has to be scrolled to, or it reads as a dead link -- the card sits
  // far below the fold on a page that is entirely in the DOM, so visibility alone proves nothing.
  test('a PR row can jump to that exercise\'s progress chart, scrolled into view', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');

    await pickExercise(page, 'Barbell Back Squat');
    await logSetAt(page, 225, 5);
    await page.getByRole('link', { name: 'PRs' }).click();
    await expect(page.locator('#main-content').getByText('Barbell Back Squat')).toBeVisible();

    await page.locator('#main-content').getByText('Barbell Back Squat').click();
    await page.getByRole('button', { name: 'View progress' }).click();

    await expect(page).toHaveURL(/\/app\/trends/);
    const heading = page.getByText(/^Exercise progress/);
    await expect(heading).toBeVisible();
    // The picker really is on the exercise we came from.
    await expect(page.locator('.exercise-select', { hasText: 'Barbell Back Squat' })).toBeVisible();

    // It actually scrolled, and the card cleared the sticky chrome rather than landing under it.
    await expect.poll(async () => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    const box = await heading.boundingBox();
    expect(box!.y).toBeGreaterThan(0);

    // The seed is consumed once: a reload must not re-apply it (React Router persists
    // location.state into window.history.state).
    await page.reload();
    await expect(page.getByText(/^Exercise progress/)).toBeVisible();
    await expect.poll(async () => page.evaluate(() => window.scrollY)).toBe(0);
  });

  // The per-session list of best sets under the chart is gone; it repeated what the chart plots.
  // What replaced it has to actually work.
  test('the Trends progress card links into a filtered History', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');

    await pickExercise(page, 'Barbell Back Squat');
    await logSetAt(page, 225, 5);
    await page.getByRole('link', { name: 'Trends' }).click();

    await page.getByRole('button', { name: 'View history for Barbell Back Squat' }).click();
    await expect(page).toHaveURL(/\/app\/history/);
    await expect(page.getByRole('button', { name: 'Stop filtering to Barbell Back Squat' })).toBeVisible();
  });

  test('the exercise screen\'s "View exercise history" link deep-links into a filtered History with a way back, and the seed does not survive a reload', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');

    await pickExercise(page, 'Barbell Bench Press');
    await logSetAndDismissCelebration(page);

    await page.getByRole('button', { name: /View exercise history for Barbell Bench Press/ }).click();

    await expect(page).toHaveURL(/\/app\/history/);
    await expect(page.getByText(/Back to Barbell Bench Press/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Stop filtering to Barbell Bench Press' })).toBeVisible();

    // The "Back to" link returns to the exact exercise screen it came from.
    await page.getByText(/Back to Barbell Bench Press/).click();
    await expect(page).toHaveURL(/\/app\/log/);
    await expect(logSetButton(page)).toBeVisible();

    // Re-follow the deep link, then reload -- the seed is scrubbed from router state the moment
    // History mounts, so even a hard reload on this exact URL must NOT resurrect the filter.
    await page.getByRole('button', { name: /View exercise history for Barbell Bench Press/ }).click();
    await expect(page.getByRole('button', { name: 'Stop filtering to Barbell Bench Press' })).toBeVisible();

    await page.reload();
    await expect(page.getByText('Today')).toBeVisible(); // History has rendered post-reload
    await expect(page.getByText(/Back to Barbell Bench Press/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Stop filtering to Barbell Bench Press' })).toHaveCount(0);
    await expect(page.locator('#main-content').getByText('Barbell Bench Press')).toBeVisible(); // still there, just unfiltered
  });

  // Regression test for a real bug (found 2026-08-05): PersonExerciseService#listForPerson's
  // picker-membership check counted favorite/note/logged but not tags or custom fields, so
  // tagging a never-logged/favorited exercise applied the tag successfully server-side but the
  // exercise never entered the person-scoped list that carries tags -- the chip could never
  // render anywhere, not even after navigating away and back, because there was no refetch that
  // would ever include it. Fixed by adding tags/customFields to that union (see PersonExercise's
  // class comment). This spec deliberately tags BEFORE ever logging or favoriting, unlike the
  // spec above (which happens to log first) -- that ordering is exactly what exposed the bug.
  test('tagging a never-logged, never-favorited exercise shows the tag immediately, with no navigation needed', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');

    await pickExercise(page, 'Barbell Bench Press');
    await expect(logSetButton(page)).toBeVisible();
    await tagExercise(page, 'Push');

    await expect(page.getByText('Push')).toBeVisible();
  });
});

// The PRs board absorbed "what got better lately" when the Trends Recent PRs card was removed as
// redundant, so ordering is now a first-class control here rather than a fixed A-Z list.
test.describe('PRs board sorting', () => {
  // Selected by testid, not by text shape. The old form matched every button whose text started
  // "Barbell ", which coupled this helper to the row's internal layout -- a row gained a chevron
  // and a destination chooser, and any future control carrying an exercise name would break it
  // again.
  const boardOrder = async (page) => page.getByTestId('pr-row').allTextContents();

  // Each PR has to land in its OWN session. A PR row is dated by its session's startedAt, so three
  // exercises logged in one workout share a timestamp exactly and fall through to the name
  // tiebreak -- which silently turns "most recent" into "A-Z" and makes the test unable to tell
  // the two sorts apart. Retroactive sessions are the only way to get genuinely distinct dates.
  async function logPastPr(page, date: string, exercise: string, weight: number, reps: number) {
    await page.getByRole('link', { name: 'History' }).click();
    await openLogPastWorkout(page);

    const modal = page.getByRole('dialog');
    await pickWorkoutDay(modal, date);
    await modal.locator('input[type="time"]').fill('09:00');
    await modal.getByRole('button', { name: 'Start adding sets' }).click();
    await expectEditingPastWorkout(page);

    await pickExercise(page, exercise);
    // logSetAt rather than a bare setStepper pair: the draft is re-seeded when the summary queries
    // settle and will otherwise stomp the weight between typing it and submitting, logging the set
    // at whatever the prefill offered (see its comment). Every set here is its exercise's first ever, so the
    // celebration fires even for a retroactive session -- it keys off the server's isPR, not
    // live-vs-past.
    await logSetAt(page, weight, reps);

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page).toHaveURL(/\/app\/history/);
  }

  // Dates, names and weights are chosen so all three sorts give DIFFERENT orders -- with the
  // obvious data two of them coincide and the test would pass while the sort key was ignored.
  //   dates    Jan 10 / Jan 20 / Feb 01  =>  recent:  Bench, Deadlift, Squat
  //   names                              =>  A-Z:     Squat("Back"), Bench, Deadlift
  //   est 1RM  247.5 / 336 / 234.3       =>  1RM:     Deadlift, Squat, Bench
  test('orders by most recent PR, name, or estimated 1RM', async ({ page, request }) => {
    // Plus, because the dates below are chosen months apart to make the three sorts differ -- and
    // months apart is outside the Free tier's 90-day window, which would correctly hide all three
    // and leave nothing to sort. The sort is what this spec is about, not the window.
    const email = await registerHousehold(page, request, 'Nate');
    await setBillingPlan(request, email, 'PLUS');
    await page.reload();

    await logPastPr(page, '2026-01-10', 'Barbell Back Squat', 225, 3); // 225 * (1 + 3/30) = 247.5
    await logPastPr(page, '2026-01-20', 'Barbell Deadlift', 315, 2); //   315 * (1 + 2/30) = 336
    await logPastPr(page, '2026-02-01', 'Barbell Bench Press', 185, 8); // 185 * (1 + 8/30) = 234.3

    await page.getByRole('link', { name: 'PRs' }).click();
    await expect(page.locator('#main-content').getByText('Barbell Deadlift')).toBeVisible();

    // Default: newest PR first, which is what the removed Trends card was for.
    await expect.poll(async () => await boardOrder(page)).toEqual([
      expect.stringContaining('Barbell Bench Press'),
      expect.stringContaining('Barbell Deadlift'),
      expect.stringContaining('Barbell Back Squat'),
    ]);

    await sortBoard(page, 'Name A–Z');
    await expect.poll(async () => await boardOrder(page)).toEqual([
      expect.stringContaining('Barbell Back Squat'),
      expect.stringContaining('Barbell Bench Press'),
      expect.stringContaining('Barbell Deadlift'),
    ]);

    // Epley, not raw weight: the 315x2 deadlift leads, and the 185x8 bench places last despite
    // the squat being the lighter bar.
    await sortBoard(page, 'Best est. 1RM');
    await expect.poll(async () => await boardOrder(page)).toEqual([
      expect.stringContaining('Barbell Deadlift'),
      expect.stringContaining('Barbell Back Squat'),
      expect.stringContaining('Barbell Bench Press'),
    ]);

    // The choice is per-person state, so it has to survive leaving the tab and coming back --
    // unlike the search/tag filter beside it, which deliberately clears.
    await page.getByRole('link', { name: 'Log' }).click();
    await expect(page).toHaveURL(/\/app\/log/);
    await page.getByRole('link', { name: 'PRs' }).click();
    await expect(page.getByRole('button', { name: 'Sort: Best est. 1RM' })).toBeVisible();
  });

  // The record picker re-measures the whole board. Est. 1RM and Top weight deliberately DISAGREE
  // on this data -- Epley rewards reps, so the 185x8 bench out-estimates the 225x3 squat while
  // losing to it on raw weight. A fixture where they agreed would pass against a picker that did
  // nothing at all.
  test('the record picker changes what every row shows, and what the sort ranks on', async ({ page, request }) => {
    const email = await registerHousehold(page, request, 'Nate');
    await setBillingPlan(request, email, 'PLUS');
    await page.reload();

    await logPastPr(page, '2026-01-10', 'Barbell Back Squat', 225, 3); // est 1RM 247.5, top weight 225
    await logPastPr(page, '2026-02-01', 'Barbell Bench Press', 185, 8); // est 1RM 234.3, top weight 185

    await page.getByRole('link', { name: 'PRs' }).click();
    await expect(page.locator('#main-content').getByText('Barbell Back Squat')).toBeVisible();

    await sortBoard(page, 'Best est. 1RM');
    await expect.poll(async () => await boardOrder(page)).toEqual([
      expect.stringContaining('Barbell Back Squat'), // 247.5
      expect.stringContaining('Barbell Bench Press'), // 234.3
    ]);

    // Switching the record switches the numbers AND the sort's label, since they are one choice.
    await page.getByLabel('Record', { exact: true }).selectOption('heaviest');
    await expect(page.getByRole('button', { name: 'Sort: Heaviest weight' })).toBeVisible();
    await expect.poll(async () => await boardOrder(page)).toEqual([
      expect.stringContaining('225'),
      expect.stringContaining('185'),
    ]);

    // Per-person and persisted, exactly like the sort beside it.
    await page.getByRole('link', { name: 'Log' }).click();
    await expect(page).toHaveURL(/\/app\/log/);
    await page.getByRole('link', { name: 'PRs' }).click();
    await expect(page.getByLabel('Record', { exact: true })).toHaveValue('heaviest');
  });

  // A pull-up has no top weight at all. It must never read "0 lb", it must say WHY, and it must
  // sink below every ranked row rather than tying at zero and interleaving.
  //
  // ⚠️ It used to render a bare em dash here, and that is what changed (2026-09-20): a dash says
  // "nothing here" about a row that has a record -- 12 reps -- so "this exercise has no record"
  // and "this exercise has no TOP WEIGHT record" looked identical, and only the second was true.
  // The row now falls back to its est.-1RM record (prMeasures.js#measureFallback), drawn in
  // --color-muted so it can never read as the selected measure.
  //
  // The SORT is deliberately untouched by that, and this spec is the guard: measureEntry still
  // returns null for these rows, so prSort still groups them last. Showing a rep count must not
  // let a pull-up outrank a genuinely light lift on a weight-based sort.
  test('an exercise the record cannot measure shows what it does have, and sorts last', async ({ page, request }) => {
    const email = await registerHousehold(page, request, 'Nate');
    await setBillingPlan(request, email, 'PLUS');
    await page.reload();

    await logPastPr(page, '2026-01-10', 'Barbell Back Squat', 225, 3);
    await logPastPr(page, '2026-02-01', 'Pull-up', 0, 12);

    await page.getByRole('link', { name: 'PRs' }).click();
    await expect(page.locator('#main-content').getByText('Pull-up')).toBeVisible();

    await page.getByLabel('Record', { exact: true }).selectOption('heaviest');
    await sortBoard(page, 'Heaviest weight');

    const rows = page.getByTestId('pr-row');
    await expect.poll(async () => (await rows.allTextContents()).map((t) => t.split('\n')[0])).toEqual([
      expect.stringContaining('Barbell Back Squat'),
      expect.stringContaining('Pull-up'),
    ]);
    // The record it DOES have, plus the reason this measure does not apply -- and still never a zero.
    await expect(rows.nth(1)).toContainText('12 reps');
    await expect(rows.nth(1)).toContainText('Bodyweight');
    await expect(rows.nth(1)).not.toContainText('0 lb');
    await expect(rows.nth(1)).not.toContainText('—');
  });
});

// History's and PRs' search field: the keyboard goes away on its Search key, and NOT when a finger
// drags the page. Closing it mid-scroll made Safari redraw History while it coasted -- the list
// flashed blank and the sticky chrome vanished (2026-11-27). The SessionBar, which Safari keeps just
// above the keyboard, is hidden while the field has focus instead (index.css), so it never covers
// the matches (2026-11-26). Real finger drags are sent through CDP, so Chromium only.
test.describe('History and PRs search: the keyboard and the session bar', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  async function drag(page, at: { x: number; y: number }, dy: number) {
    const cdp = await page.context().newCDPSession(page);
    const point = (y: number) => [{ x: Math.round(at.x), y: Math.round(y), id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(at.y) });
    for (let i = 1; i <= 10; i += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(at.y - (dy * i) / 10) });
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(150);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  }

  test('typing hides the session bar; a drag keeps the keyboard; the Search key puts it away', async ({ page, request, browserName }) => {
    test.skip(browserName !== 'chromium', 'touch drags are sent through CDP');
    await registerHousehold(page, request, 'Nate');
    await pickExercise(page, 'Barbell Bench Press');
    await logSetAndDismissCelebration(page);
    // By class, not role: a role query skips a hidden element, and the bar is hidden on purpose.
    const bar = page.locator('.session-bar');

    for (const tab of ['History', 'PRs']) {
      await page.getByRole('link', { name: tab, exact: true }).click();
      const field = page.getByRole('searchbox', { name: 'Search exercises' });
      await expect(bar).toBeVisible();

      await field.tap();
      await page.keyboard.type('bench');
      await expect(field).toBeFocused();
      await expect(bar, 'hidden while typing').toBeHidden();
      // All of it, children included: with `visibility: hidden` iPhone Safari still drew "End workout".
      await expect(bar.getByText('End workout', { exact: true })).toBeHidden();
      expect(await bar.evaluate((el) => getComputedStyle(el).display), 'removed, not just made invisible').toBe('none');

      await drag(page, { x: 195, y: 600 }, 120);
      await expect(field, 'a drag keeps the keyboard up').toBeFocused();
      await expect(bar).toBeHidden();

      await page.keyboard.press('Enter');
      await expect(field).not.toBeFocused();
      await expect(field).toHaveValue('bench');
      await expect(bar, 'back once typing is done').toBeVisible();
    }
  });
});
