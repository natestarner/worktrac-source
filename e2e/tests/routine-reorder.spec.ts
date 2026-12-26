import { test, expect, Page, APIRequestContext } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { goHardOffline, goOnline } from './support/offline';
import { addExerciseToRoutine, startNewRoutine } from './support/exercises';
import { enterReorder, reorderRoutinesButton } from './support/routineCards';

// Routines are listed in the person's own order (routines.sort_order, V61/V62) rather than
// created_at ASC, which used to put the routine someone built first at the top of both this tab
// and the Log picker's quick-start block.
//
// The POINTER path is what this file exists for. RoutinesTab.test.jsx covers the keyboard path
// (which is hand-rolled precisely so it is unit-testable), but dnd-kit's PointerSensor derives
// everything from measured DOM rects, so a real drag can only be proven in a real browser.

const ROUTINE_NAMES = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'];

async function seedRoutines(page: Page, request: APIRequestContext, names: string[]) {
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const { apiUrl } = await (await request.get('/config.json')).json();
  const headers = { Authorization: `Bearer ${token}` };
  const people = await (await request.get(`${apiUrl}/api/people`, { headers })).json();
  const personId = people[0].id;
  const catalog = await (await request.get(`${apiUrl}/api/exercises`, { headers })).json();

  // A new routine goes on TOP of the list, so seed in reverse: the list then reads in `names`
  // order, which is what every spec below starts from.
  for (const name of [...names].reverse()) {
    await request.post(`${apiUrl}/api/people/${personId}/routines`, {
      headers,
      // RoutineRequest carries a prescribed target per exercise (V77), so a bare id list is no
      // longer the wire shape. These specs are about ORDER, so they send the no-target form.
      data: { name, exercises: [{ exerciseId: catalog[0].id }] },
    });
  }

  // Seeding goes in behind the app back, so the Routines tab would otherwise render the empty
  // list it fetched at boot -- still "fresh" under the 60s staleTime, and nothing on that tab
  // invalidates it the way LogTab does for the picker. A reload is what forces it: routines is
  // one of the keys offlineCacheWarm marks refreshAfterRestore, so the boot warm refetches it.
  await page.reload();
  await expect(page.getByRole("link", { name: "Routines" })).toBeVisible();
}

// Reads the on-screen order straight from the routine cards, which render in DOM order -- so
// this is the rendered order, not an inference from measured coordinates. Each card's text
// begins with its routine name.
//
// toHaveCount auto-waits, which the earlier locator.count() version did not: measuring a tab that
// had not finished rendering silently reported an empty (or short) order rather than failing.
// Callers wrap this in expect.poll: committing the order refetches, so the list re-renders a
// beat after Done. A bare toEqual on the returned array is one-shot and would capture the
// pre-refetch order -- correct data, read too early.
async function visibleRoutineOrder(page: Page, names: string[]) {
  // The person's own cards only: Explore's cards are cards too, and sit on this tab wherever a
  // Huddle login is set (local's seed, lower).
  const cards = page.getByTestId('routine-card');
  await expect(cards).toHaveCount(names.length);
  const texts = await cards.allTextContents();
  return texts.map((text) => names.find((name) => text.trim().startsWith(name))).filter(Boolean);
}

test.describe('Routine reordering', () => {
  test('drag reorders the list, and the new order survives a reload', async ({ page, request, isMobile }) => {
    // Driven with a mouse drag, which mobile WebKit's touch emulation does not deliver to dnd-kit's
    // pointer sensor. A touch-driven drag needs its own harness; until then, desktop only.
    test.skip(isMobile, 'mouse-driven dnd-kit drag; touch drag needs its own harness');
    await registerHousehold(page, request, 'Nico');
    await seedRoutines(page, request, ROUTINE_NAMES);

    await page.getByRole('link', { name: 'Routines' }).click();
    await expect.poll(() => visibleRoutineOrder(page, ROUTINE_NAMES)).toEqual(ROUTINE_NAMES);

    await enterReorder(page);

    // Drag Echo (last) up onto Alpha (first). dnd-kit's PointerSensor has a 4px activation
    // distance, so the pointer has to actually travel before the drag starts -- a single
    // move-and-release never activates it.
    const source = page.getByRole('button', { name: 'Reorder: Echo (5 of 5)' });
    const target = page.getByRole('button', { name: 'Reorder: Alpha (1 of 5)' });
    const from = (await source.boundingBox())!;
    const to = (await target.boundingBox())!;

    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 - 12, { steps: 5 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.mouse.up();

    await expect(page.getByRole('button', { name: 'Reorder: Echo (1 of 5)' })).toBeVisible();

    // dnd-kit suppresses clicks while a drag is active (a document-level capture listener added
    // in handleStart) and removes it on a 50ms setTimeout after the drop -- so the drag's own
    // synthetic click can't be read as a tap. A real person cannot drop and reach Done inside
    // 50ms; Playwright can, and the click is swallowed with no error. This is the rare case where
    // a fixed wait is the honest tool: what we are waiting out is a fixed timer in a dependency,
    // with no observable signal to poll for.
    await page.waitForTimeout(150);

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('button', { name: /^Sort: / })).toBeVisible();

    const expected = ['Echo', 'Alpha', 'Bravo', 'Charlie', 'Delta'];
    await expect.poll(() => visibleRoutineOrder(page, ROUTINE_NAMES)).toEqual(expected);

    // The reload is the point: sort_order has to have reached the database, not just the cache.
    await page.reload();
    await expect(page.getByRole('button', { name: /^Sort: / })).toBeVisible();
    await expect.poll(() => visibleRoutineOrder(page, ROUTINE_NAMES)).toEqual(expected);
  });

  // The Log picker shows only the first four routines, so the arrangement set on the Routines tab
  // is exactly what decides which four those are. That coupling is the whole reason reordering
  // was worth building.
  test('the Log picker quick-start shows the first four in the persons own order, then a card for the rest', async ({ page, request }) => {
    await registerHousehold(page, request, 'Remy');
    await seedRoutines(page, request, [...ROUTINE_NAMES, 'Foxtrot']);

    await page.getByRole('link', { name: 'Routines' }).click();
    await enterReorder(page);

    // Keyboard here rather than a drag -- this test is about the picker, and the pointer path is
    // already proven above.
    await page.getByRole('button', { name: 'Reorder: Echo (5 of 6)' }).focus();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('button', { name: 'Reorder: Echo (1 of 6)' })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();

    await page.getByRole('link', { name: 'Log' }).click();

    await expect(page.getByRole('button', { name: 'Echo', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Charlie', exact: true })).toBeVisible();
    // Fifth and sixth in the new order: not cards of their own, but named on the last card, which goes to
    // the Routines tab with every one (Nate, 2026-12-26).
    await expect(page.getByRole('button', { name: 'Delta', exact: true })).toHaveCount(0);
    const rest = page.getByRole('button', { name: 'All 6 routines', exact: true });
    await expect(rest).toContainText('Delta');
    await expect(rest).toContainText('Foxtrot');

    await rest.click();
    await expect(page).toHaveURL(/\/app\/routines$/);
    await expect(page.getByRole('button', { name: 'Start Delta', exact: true })).toBeVisible();
  });

  // On a desktop nothing swipes and the row has no scrollbar, so its fourth card could be seen at the
  // edge and not reached (Nate, 2026-12-23). A phone (the nightly's WebKit run) has the swipe instead,
  // so there the arrows must stay hidden and the row must still be one a finger can move.
  test('the Log picker row reaches its last routine, by arrows with a mouse, and "View all" opens the Routines tab', async ({ page, request, isMobile }) => {
    await registerHousehold(page, request, 'Remy');
    await seedRoutines(page, request, ROUTINE_NAMES.slice(0, 4));
    await page.getByRole('link', { name: 'Log' }).click();
    const last = page.getByRole('button', { name: 'Start Delta', exact: true });
    await expect(last).not.toBeInViewport();

    if (isMobile) {
      await expect(page.getByRole('button', { name: /^Scroll routines/ })).toHaveCount(0);
      // Playwright's mobile WebKit can't swipe, so: the row is a scroller, and its far end shows the card.
      const reached = await last.evaluate((card) => {
        let row = card.parentElement;
        while (row && !['auto', 'scroll'].includes(getComputedStyle(row).overflowX)) row = row.parentElement;
        row?.scrollTo({ left: row.scrollWidth, behavior: 'instant' });
        return Boolean(row);
      });
      expect(reached, 'the routine cards sit in a row that scrolls sideways').toBe(true);
      await expect(last).toBeInViewport({ ratio: 1 });
    } else {
      const right = page.getByRole('button', { name: 'Scroll routines right' });
      await right.focus();
      await page.keyboard.press('Enter');
      await expect(last).toBeInViewport({ ratio: 1 });
      await expect(right).toHaveAttribute('aria-disabled', 'true');
      await expect(right).toBeFocused();

      await page.getByRole('button', { name: 'Scroll routines left' }).click();
      await expect(page.getByRole('button', { name: 'Start Alpha', exact: true })).toBeInViewport({ ratio: 1 });
    }

    await page.getByRole('button', { name: 'View all 4 routines' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
  });

  // A routine just built is the one about to be used, so it goes on TOP -- of the Routines tab and
  // of the Log picker's quick-start block, which shows only the first four. It used to append,
  // which put a fifth routine out of sight on the Log tab until reordered.
  test('a newly created routine goes to the top of the list', async ({ page, request }) => {
    await registerHousehold(page, request, 'Tove');
    await seedRoutines(page, request, ROUTINE_NAMES);

    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Zulu');
    await addExerciseToRoutine(page, 'Barbell Bench Press');
    await page.getByRole('button', { name: 'Save routine' }).click();

    const expected = ['Zulu', ...ROUTINE_NAMES];
    await expect.poll(() => visibleRoutineOrder(page, expected)).toEqual(expected);

    // The Log picker reads the same order: the new one is on screen, the fifth has no card.
    await page.getByRole('link', { name: 'Log' }).click();
    await expect(page.getByRole('button', { name: 'Zulu', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delta', exact: true })).toHaveCount(0);
  });

  // Routine CRUD is Tier-3 (online-gated). The gate has to be on the way IN -- refusing at Done,
  // after someone has arranged five routines, would throw the arrangement away.
  test('refuses to open the reorder mode while offline, rather than failing on Done', async ({ page, request }) => {
    await registerHousehold(page, request, 'Sasha');
    await seedRoutines(page, request, ROUTINE_NAMES);

    await page.getByRole('link', { name: 'Routines' }).click();
    // Reorder routines is in the sort sheet (the routines list hand-off, loop 1).
    const reorder = await reorderRoutinesButton(page);
    await expect(reorder).toBeEnabled();

    await goHardOffline(page);
    await expect(reorder).toBeDisabled();
    await expect(reorder).toContainText('Reordering routines needs a connection.');

    await goOnline(page);
    await expect(reorder).toBeEnabled();
  });
});
