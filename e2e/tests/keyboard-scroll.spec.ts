import { test, expect, Page, Locator } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addPerson } from './support/people';
import { addExerciseToRoutine, addOwnExercise, backToPicker, logSetButton, searchField, searchFor, searchScreen, searchTrigger, startNewRoutine } from './support/exercises';

// What the iPhone keyboard does to scrolling, and the one mechanism that answers it
// (frontend/src/lib/visibleViewport.js). Reported 2026-11-08, on iPhone Safari and in the App
// Store app, portrait:
//   1. The Add exercise and New routine dialogs went partly off the top of the screen once the
//      keyboard was up, and could not be scrolled back.
//   2. Focusing the Log picker's search left the top of the field (its orange focus border) under
//      the tab bar.
//   3. The first letter typed there jumped the page to the bottom of the list and back, and hid
//      "Or pick an exercise".
// 2 and 3 were fixed by scrolling the page to the field, which the App Store app's keyboard then
// defeated about half the time (#626); a full-screen layer replaced that and broke differently
// (2026-11-26). The search is now its own screen, opened by a tap that focuses its field at the
// top: nothing moves while the keyboard opens. docs/architecture/exercise-search-history.md.
//
// No browser here opens a software keyboard. Two shapes stand in for it:
//   - The App Store app's: the window itself shrinks above the keyboard (`Keyboard.resize:
//     "native"`), i.e. a short viewport. Driven with setViewportSize.
//   - Safari's: the window stays full height and only the VISUAL viewport shrinks and pans. A
//     Chromium page can't fake visualViewport, so the dialog spec publishes the two values the app
//     derives from it (`--visible-viewport-top` / `-height`) itself, onto the dialog's scrim where
//     the app puts them; that the app publishes them from visualViewport is pinned by
//     visibleViewport.test.js.

// iPhone portrait width, with the height left above an open keyboard.
const KEYBOARD_UP = { width: 390, height: 420 };
// The same phone with the keyboard down.
const PHONE = { width: 390, height: 844 };

// The dialog's entrance animation holds it off its resting box until it finishes (e2e-tests.md,
// "Before measuring pixels inside a Modal").
async function dialogSettled(dialog: Locator) {
  await expect
    .poll(() =>
      dialog.evaluate((el) => el.getAnimations().length === 0 && getComputedStyle(el).transform === 'none'),
    )
    .toBe(true);
}

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  expect(b, 'element must be laid out').not.toBeNull();
  return b!;
}

// Every part of `inner` is inside the band top..bottom (1px of sub-pixel slack).
async function expectWithin(inner: Locator, top: number, bottom: number, label: string) {
  const b = await box(inner);
  expect(b.y, `${label}: top edge is above the visible area`).toBeGreaterThanOrEqual(top - 1);
  expect(b.y + b.height, `${label}: bottom edge is below the visible area`).toBeLessThanOrEqual(bottom + 1);
}

// Whether the app's SAVED query cache (one JSON string under 'worktrac-query-cache' in idb-keyval's
// store, as historyConvergence.ts reads it) holds a person's exercise by this name under its real,
// synced id -- what a reload will restore.
async function savedPersonExercisesHold(page: Page, name: string): Promise<boolean> {
  return page.evaluate(
    (wanted) =>
      new Promise<boolean>((resolve) => {
        const open = indexedDB.open('keyval-store');
        open.onerror = () => resolve(false);
        open.onsuccess = () => {
          try {
            const get = open.result.transaction('keyval', 'readonly').objectStore('keyval').get('worktrac-query-cache');
            get.onerror = () => resolve(false);
            get.onsuccess = () => {
              if (!get.result) return resolve(false);
              const queries = JSON.parse(get.result).clientState?.queries ?? [];
              resolve(
                queries.some(
                  (q: { queryKey?: unknown[]; state?: { data?: unknown } }) =>
                    q.queryKey?.[0] === 'person-exercises' &&
                    Array.isArray(q.state?.data) &&
                    (q.state!.data as { id: unknown; name: string }[]).some(
                      (e) => e.name === wanted && typeof e.id === 'number',
                    ),
                ),
              );
            };
          } catch {
            resolve(false);
          }
        };
      }),
    name,
  );
}

async function twoPersonHousehold(page: Page, request: Parameters<typeof registerHousehold>[1]) {
  await registerHousehold(page, request, 'Jordan');
  // Two people put the person bar INSIDE the sticky chrome: the taller (~141px) case the old fixed
  // 132px clearance undershot.
  await addPerson(page, 'Sam');
  await page.getByRole('button', { name: 'Jordan', exact: true }).click();
}

test.describe('the keyboard and scrolling', () => {
  // Scrolling to the top in the tap itself did both at once: the browser had saved the page being left at 0.
  test('a tab opens at its top, and Back returns to where the last one was', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');
    await page.setViewportSize({ width: 390, height: 420 });
    const tabs = page.getByLabel('Sections');
    const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
    await page.evaluate(() => window.scrollTo(0, 150));
    await expect.poll(scrollY).toBe(150);

    // dispatchEvent: a real click would first scroll the tab bar into view.
    await tabs.getByRole('link', { name: 'Routines' }).dispatchEvent('click');
    await expect(page).toHaveURL(/\/app\/routines$/);
    await expect.poll(scrollY).toBe(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/log$/);
    await expect.poll(scrollY).toBe(150);
  });

  test('a dialog fits above the keyboard in the app, header and first field visible', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jordan');
    await page.setViewportSize(KEYBOARD_UP);
    // New routine was this dialog until the routine builder became a page (2026-12-04).
    await page.getByRole('button', { name: '+ Add person' }).click();

    const dialog = page.getByRole('dialog');
    await dialogSettled(dialog);
    await expectWithin(dialog, 0, KEYBOARD_UP.height, 'add-person dialog');
    await expectWithin(dialog.getByRole('button', { name: 'Close' }), 0, KEYBOARD_UP.height, 'close button');
    await expectWithin(dialog.getByPlaceholder('Name', { exact: true }), 0, KEYBOARD_UP.height, 'name field');

    // Everything else is reachable by scrolling the dialog itself.
    const footer = dialog.getByRole('button', { name: 'Add', exact: true });
    await footer.scrollIntoViewIfNeeded();
    await expectWithin(footer, 0, KEYBOARD_UP.height, 'save button');
  });

  test("a dialog follows Safari's view when the keyboard pans it", async ({ page, request }) => {
    await registerHousehold(page, request, 'Jordan');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '+ Add your own exercise' }).click();
    const dialog = page.getByRole('dialog');
    await dialogSettled(dialog);

    // The app publishes the visible part onto the open dialog's scrim, never the page's root:
    // custom properties inherit, and on the root every keyboard frame restyled the whole page.
    const published = await dialog.evaluate((el) => ({
      scrim: (el.parentElement as HTMLElement).style.getPropertyValue('--visible-viewport-height'),
      root: document.documentElement.style.getPropertyValue('--visible-viewport-height'),
    }));
    expect(published.scrim, 'published onto the scrim').not.toBe('');
    expect(published.root, 'never onto the root').toBe('');

    // Safari with the keyboard up: the visible part is 250..610 of a full-height page.
    await dialog.evaluate((el) => {
      const scrim = (el.parentElement as HTMLElement).style;
      scrim.setProperty('--visible-viewport-top', '250px');
      scrim.setProperty('--visible-viewport-height', '360px');
    });
    await expectWithin(dialog, 250, 610, 'add exercise dialog');
    await expectWithin(dialog.getByRole('button', { name: 'Close' }), 250, 610, 'close button');
    await expectWithin(dialog.getByRole('textbox').first(), 250, 610, 'name field');
  });
});

// Records window.scrollY and the search field's top on every frame until stopped. A retrying
// matcher would wait out a field that moved and came back; samples cannot.
async function startSampling(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __samples: { scrollY: number; top: number }[]; __sampling: boolean };
    w.__samples = [];
    w.__sampling = true;
    const sample = () => {
      const field = document.querySelector('[aria-label="Exercise search"] input');
      if (field) w.__samples.push({ scrollY: Math.round(window.scrollY), top: Math.round(field.getBoundingClientRect().top) });
      if (w.__sampling) requestAnimationFrame(sample);
    };
    sample();
  });
}
async function stopSampling(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __samples: { scrollY: number; top: number }[]; __sampling: boolean };
    w.__sampling = false;
    return w.__samples;
  });
}

// The Log tab's exercise search is its own SCREEN (ExerciseSearchScreen): the Log page's search
// "field" is a button, and a tap opens an ordinary page with the field at the top, focused in the
// same click, and the results below it in normal document flow. Nothing moves while the keyboard
// opens, which is what every earlier design (scroll the page to the field; a fixed layer) got wrong
// on iPhones. docs/architecture/exercise-search-history.md.
test.describe('the exercise search screen', () => {
  test('a tap opens it: the field focused at the top, the chrome gone, and the field never moves', async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    // The tap lands on a full-height phone; the keyboard (the app's window shrinking) comes after.
    await page.setViewportSize(PHONE);
    await searchTrigger(page).click();

    const screen = searchScreen(page);
    await expect(screen).toBeVisible();
    await expect(searchField(page)).toBeFocused();
    // The chrome is hidden, so the search bar is the top of the page.
    await expect(page.locator('.app-chrome')).toBeHidden();
    await expect(page.locator('.header-bar')).toBeHidden();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const top = Math.round((await box(searchField(page))).y);
    expect(top, 'the field is at the top of the screen').toBeLessThanOrEqual(40);

    // The keyboard arrives, and results draw under the field as it is typed into. Not one frame
    // may move the field.
    await startSampling(page);
    await page.setViewportSize(KEYBOARD_UP);
    await searchField(page).pressSequentially('press');
    await expect(page.getByText('Search results', { exact: true })).toBeVisible();
    await page.waitForTimeout(400); // a few more frames, for anything the typing set off
    const samples = await stopSampling(page);
    expect(samples.length, 'the sampler must have run').toBeGreaterThan(3);
    for (const s of samples) {
      expect(s.top, 'the field moved').toBe(top);
      expect(s.scrollY, 'the page scrolled').toBe(0);
    }
  });

  test('the results scroll with the page, under a field that stays put, and end at "+ Add your own exercise"', async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    await page.setViewportSize(KEYBOARD_UP);
    await searchFor(page, 'press');
    await expect(page.getByText('Search results', { exact: true })).toBeVisible();
    const top = Math.round((await box(searchField(page))).y);

    // Ordinary page scrolling: there is more than fits, and the end can be reached.
    const room = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    expect(room, 'the results run past the screen').toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const add = searchScreen(page).getByRole('button', { name: '+ Add your own exercise' });
    await expectWithin(add, 0, KEYBOARD_UP.height, 'the last control, scrolled to');
    // The field stuck to the top through the scroll.
    expect(Math.round((await box(searchField(page))).y), 'the field scrolled away').toBe(top);
    // And nothing to scroll into past it: the SessionBar's reserved space goes with the bar
    // (Brave scrolled well past the end in the layer this replaced).
    const below = await add.evaluate((el) => document.documentElement.scrollHeight - (el.getBoundingClientRect().bottom + window.scrollY));
    expect(below, 'blank space under the last control').toBeLessThan(80);
  });

  test('with nothing typed it lists the whole library A-Z; typing narrows it, clearing brings it back', async ({ page, request }) => {
    await registerHousehold(page, request, 'Browse');
    // The list is drawn AFTER the tap: the field is focused inside the tap's click handler, so
    // anything drawn on mount delays the keyboard (~200 rows held the tap 0.65-1.4s on a phone-speed
    // CPU). So at the instant the field takes the focus, no result row may exist yet.
    await page.evaluate(() => {
      document.addEventListener(
        'focusin',
        (e) => {
          // The field, not the Log page's trigger button of the same name.
          const el = e.target as HTMLElement;
          if (el.tagName !== 'INPUT' || el.getAttribute('aria-label') !== 'Search all exercises') return;
          // Scoped to the search screen: the Log page under it is only hidden, and a new person's
          // starters there are the same rows (ExerciseSearchResults).
          (window as any).__rowsAtFocus ??= document.querySelectorAll('.exercise-search-screen button[id][aria-label]').length;
        },
        true,
      );
    });
    await searchTrigger(page).click();
    const screen = searchScreen(page);
    await expect(screen.getByText('All exercises', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as any).__rowsAtFocus), 'rows drawn inside the tap').toBe(0);
    // Each result row is the button carrying the exercise's id (ExerciseSearchResults).
    const rowNames = () => screen.locator('button[id][aria-label]').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    // Polled, not read once: the rows draw a moment after the heading (useDeferredValue).
    await expect.poll(async () => (await rowNames()).length, { message: 'the library, not a handful' }).toBeGreaterThan(100);
    const all = await rowNames();
    expect(all).toEqual([...all].sort((a, b) => a.localeCompare(b)));
    expect(all).toContain('Barbell Bench Press');

    await searchField(page).fill('bench');
    await expect(screen.getByText('Search results', { exact: true })).toBeVisible();
    const matches = await rowNames();
    expect(matches.length).toBeLessThan(all.length);
    for (const name of matches) expect(all).toContain(name);

    await searchField(page).fill('');
    await expect(screen.getByText('All exercises', { exact: true })).toBeVisible();
    expect(await rowNames()).toEqual(all);
    // Chosen straight from the list, like any result.
    await screen.getByRole('button', { name: 'Barbell Bench Press', exact: true }).click();
    await expect(screen).toBeHidden();
    await expect(logSetButton(page)).toBeVisible();
  });

  test('Cancel goes back to the Log page where it was, and the typed search goes with it', async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    await page.setViewportSize(KEYBOARD_UP);
    // The field mid-page: scroll so it sits a little way down the screen. A REAL scroll, and asserted:
    // scrollIntoViewIfNeeded did nothing when the button was already in view, so this started at 0,
    // "came back to 0" whatever Cancel did, and the bug it exists for shipped (1.5 test pass: Cancel
    // left the page at the top, because the browser's own Back restore put back the 0 it saved when
    // the search entry was pushed).
    const scrolledTo = await searchTrigger(page).evaluate((el) => {
      window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - 120));
      return window.scrollY;
    });
    expect(scrolledTo, 'the page must really be scrolled, or this proves nothing').toBeGreaterThan(0);
    const triggerTop = Math.round((await box(searchTrigger(page))).y);

    await searchFor(page, 'bench');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();

    await expect(searchScreen(page)).toHaveCount(0);
    await expect(page.locator('.app-chrome')).toBeVisible();
    await expect(searchTrigger(page)).toHaveText('Search all exercises');
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolledTo);
    expect(Math.round((await box(searchTrigger(page))).y)).toBe(triggerTop);
    // Cancel means "never mind": the next search starts empty.
    await searchTrigger(page).click();
    await expect(searchField(page)).toHaveValue('');
  });

  // Back pressed the moment the URL changes, before React Router has rendered the search route (a
  // transition): the route never "leaves" anything, so only popstate can close it. Red in WebKit
  // before the popstate listener (2026-11-26).
  test("the browser's Back closes it too, however soon it is pressed", async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    await searchTrigger(page).click();
    await expect(page).toHaveURL(/\/app\/log\/search$/);
    await page.goBack();
    await expect(searchScreen(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/log$/);
    await expect(searchTrigger(page)).toBeVisible();
  });

  // Only a tap can raise the keyboard, so the screen never opens by itself.
  test('a reload on it lands on the Log page', async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    await searchFor(page, 'bench');
    await page.reload();
    await expect(page).toHaveURL(/\/app\/log$/);
    await expect(searchScreen(page)).toHaveCount(0);
    await expect(searchTrigger(page)).toHaveText('Search all exercises');
  });

  // Back goes to the screen you came from (Nate, 2026-11-29). From a search result that is the
  // results, as they were: the term, and where they were scrolled, with no keyboard (no tap raised
  // one). A second Back is the Log page. Before, the open exercise was app state, so Back popped to
  // an entry with the same URL, nothing changed on screen, and a second press was needed; now it is
  // a route of its own (/app/log/exercise/<id>).
  test('choosing a result opens it, and Back from it returns to those results, then the Log page', async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    await page.setViewportSize(PHONE);
    // Browse the whole library (nothing typed), scroll down it, and choose from there.
    await searchTrigger(page).click();
    const result = page.getByRole('button', { name: 'Leg Press', exact: true });
    await result.scrollIntoViewIfNeeded();
    const scrolledTo = await page.evaluate(() => window.scrollY);
    expect(scrolledTo, 'the list was scrolled').toBeGreaterThan(200);
    await result.click();
    await expect(logSetButton(page)).toBeVisible();
    await expect(searchScreen(page)).toHaveCount(0);
    await expect(page.locator('.app-chrome')).toBeVisible();
    await expect(page).toHaveURL(/\/app\/log\/exercise\/\d+$/);

    await page.goBack();

    await expect(searchScreen(page)).toBeVisible();
    await expect(page).toHaveURL(/\/app\/log\/search$/);
    await expect(logSetButton(page)).toHaveCount(0);
    await expect(searchField(page)).not.toBeFocused();
    await expect(result).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolledTo);

    // A typed search comes back with its term.
    await searchField(page).fill('bench');
    await page.getByRole('button', { name: 'Barbell Bench Press', exact: true }).click();
    await expect(logSetButton(page)).toBeVisible();
    await page.goBack();
    await expect(searchField(page)).toHaveValue('bench');

    await page.goBack();

    await expect(searchScreen(page)).toHaveCount(0);
    await expect(searchTrigger(page)).toBeVisible();
    await expect(page).toHaveURL(/\/app\/log$/);
  });

  // An exercise opened from the Log page itself (here, "+ Add your own exercise"; a favorite or a
  // previously logged one is the same path) goes back to the Log page. "← Log" opens it too, as a
  // plain new screen, so Back from there returns to the exercise. A reload keeps the exercise open
  // (it is the URL), and the Log tab returns to it from another tab.
  test('an exercise opened from the Log page goes back to it, by Back and by "← Log"', async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    await page.getByRole('link', { name: 'History' }).click();
    await page.getByRole('link', { name: 'Log' }).click();
    await addOwnExercise(page, 'Zorp Squat');
    await expect(logSetButton(page)).toBeVisible();
    await expect(page).toHaveURL(/\/app\/log\/exercise\/[^/]+$/);

    await page.goBack();

    await expect(searchTrigger(page)).toBeVisible();
    await expect(logSetButton(page)).toHaveCount(0);
    await expect(searchScreen(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/log$/);

    // Forward reopens it; a reload keeps it; checking History and tapping Log comes back to it.
    await page.goForward();
    await expect(logSetButton(page)).toBeVisible();
    // A reload restores the query cache as last SAVED, and the save is throttled to once a second, so
    // wait for the new exercise to be in it. Reloading inside that second restores a list from before
    // the exercise existed, which looks fresh and is not refetched for up to a minute -- a gap in
    // the cache, not in the route (the Log page showed with the URL still naming the exercise; the
    // same lookup failed the same way when the open exercise was app state). Failed 2 of ~7 full runs.
    await expect.poll(() => savedPersonExercisesHold(page, 'Zorp Squat'), { timeout: 10000 }).toBe(true);
    await page.reload();
    await expect(logSetButton(page)).toBeVisible();
    await page.getByRole('link', { name: 'History' }).click();
    await page.getByRole('link', { name: 'Log' }).click();
    await expect(logSetButton(page)).toBeVisible();

    // "← Log" goes to the Log page, and Back from there returns to the exercise.
    await backToPicker(page);
    await expect(page).toHaveURL(/\/app\/log$/);
    await page.goBack();
    await expect(logSetButton(page)).toBeVisible();
  });

  // Deleting the exercise on screen goes BACK to where it was opened from (useGoBack). Opening the Log
  // page on top instead would leave the deleted exercise's address one Back away, showing nothing.
  test('deleting the exercise on screen goes back to where it was opened from', async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    await page.getByRole('link', { name: 'History' }).click();
    await page.getByRole('link', { name: 'Log' }).click();
    await addOwnExercise(page, 'Yoke Carry Press');
    await expect(logSetButton(page)).toBeVisible();
    await page.getByRole('button', { name: 'Customize this exercise' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete this exercise' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();

    await expect(searchTrigger(page)).toBeVisible();
    await expect(page).toHaveURL(/\/app\/log$/);
    await expect(page.getByRole('button', { name: 'Yoke Carry Press' })).toHaveCount(0);

    // It stepped back rather than opening another Log page: the next Back leaves the Log tab.
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/history$/);
  });

  // The App Store app always starts on /app/log (a Home Screen web app on its start URL). The open
  // exercise is a route now, so a cold start there goes on to the person's last Log screen, as the
  // persisted selection used to.
  test('a fresh start on the Log page reopens the exercise that was open', async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    await searchFor(page, 'Barbell Bench Press');
    await page.getByRole('button', { name: 'Barbell Bench Press', exact: true }).click();
    await expect(logSetButton(page)).toBeVisible();

    await page.goto('/app/log');

    await expect(logSetButton(page)).toBeVisible();
    await expect(page).toHaveURL(/\/app\/log\/exercise\/\d+$/);

    // The App Store app starts on `/` (capacitor://localhost/), which redirects to /app/log first.
    await page.goto('/');

    await expect(logSetButton(page)).toBeVisible();
    await expect(page).toHaveURL(/\/app\/log\/exercise\/\d+$/);
  });

  // Each person's Log tab goes back to THEIR last Log screen. A person switch used to file the
  // previous person's screen under the new one, so Sam's Log tab opened Jordan's exercise whenever
  // Sam's own last tab was not on Log.
  test("each person's Log tab returns to their own last Log screen", async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    const sam = page.getByRole('button', { name: 'Sam', exact: true });
    const jordan = page.getByRole('button', { name: 'Jordan', exact: true });
    await sam.click();
    await page.getByRole('link', { name: 'History' }).click();
    await jordan.click();
    await page.getByRole('link', { name: 'Log' }).click();
    await searchFor(page, 'Barbell Bench Press');
    await page.getByRole('button', { name: 'Barbell Bench Press', exact: true }).click();
    await expect(logSetButton(page)).toBeVisible();

    await sam.click();
    await expect(page).toHaveURL(/\/app\/history$/);
    await page.getByRole('link', { name: 'Log' }).click();

    await expect(searchTrigger(page)).toBeVisible();
    await expect(logSetButton(page)).toHaveCount(0);

    // And Jordan's still goes back to the exercise.
    await jordan.click();
    await expect(logSetButton(page)).toBeVisible();
  });

  // From a search result, "← Log" is the Log page, as it says, not the results. It was "← All
  // exercises" until 2026-11-29, which read as the search screen's A-Z "All exercises" list.
  test('"← Log" from a search result goes to the Log page', async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    await searchFor(page, 'Barbell Bench Press');
    await page.getByRole('button', { name: 'Barbell Bench Press', exact: true }).click();
    await expect(logSetButton(page)).toBeVisible();

    await backToPicker(page);

    await expect(searchScreen(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/log$/);
  });

  test('searching changes nothing on the Log page, and keeps "Or pick an exercise"', async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    // A routine, so the quick-start block sits above the field -- the block whose hiding once
    // moved the field on the first letter typed (2026-11-08).
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, 'Barbell Bench Press');
    await page.getByRole('button', { name: 'Save routine' }).click();
    await page.getByRole('link', { name: 'Log' }).click();
    await expect(page.getByText('Or pick an exercise', { exact: true })).toBeVisible();

    await searchFor(page, 'qzx');
    await expect(page.getByText(/No exercises match/)).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();

    await expect(page.getByText('Or pick an exercise', { exact: true })).toBeVisible();
    await expect(page.getByText('Start a routine', { exact: true })).toBeVisible();
    // "Or pick an exercise" still heads the search field: the page order never changes.
    const heading = await box(page.getByText('Or pick an exercise', { exact: true }));
    expect((await box(searchTrigger(page))).y).toBeGreaterThan(heading.y);
  });
});

// A finger, not a mouse: Chromium's touch tap ends in the same click a person's does, and the click
// handler is what focuses the field (the one place iOS raises the keyboard for a programmatic
// focus). The layer this replaced opened on touchend, and WebKit's ghost click then took the focus
// back off the field (TestFlight 1.5.0, run 40).
test.describe('the exercise search screen, by touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });

  test('a tap opens it with the field focused, and typing goes into it', async ({ page, request }) => {
    await twoPersonHousehold(page, request);
    await searchTrigger(page).tap();
    await expect(searchScreen(page)).toBeVisible();
    await expect(searchField(page)).toBeFocused();
    await page.keyboard.type('press');
    await expect(searchField(page)).toHaveValue('press');
    await expect(page.getByText('Search results', { exact: true })).toBeVisible();
  });
});

// Real finger DRAGS (CDP touch events, Chromium only): a mouse wheel never reaches touch handling.
// 2026-11-26: under the layer, "+ Add your own exercise" opened its dialog over the open search and
// a touch guard froze it. The screen has no guard, but the dialog opened from it must still scroll.
test.describe('the exercise search screen, by finger drag', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: KEYBOARD_UP });

  // A finger's drag: a frame between moves, and a pause before lifting, so it scrolls without
  // flinging. Ten moves with no time between them read as infinite speed, Chromium starts a fling
  // that outlasts any wait, and it then suppresses the next tap as a fling-stop -- measured
  // 2026-11-26: after such a drag a tap sent touchstart/touchend and no click at all.
  async function drag(page: Page, at: { x: number; y: number }, dy: number) {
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

  test('a drag scrolls the results, and the Add exercise dialog opened from them', async ({ page, request, browserName }) => {
    test.skip(browserName !== 'chromium', 'touch drags are sent through CDP');
    await twoPersonHousehold(page, request);
    await searchTrigger(page).tap();
    await page.keyboard.type('press');
    await expect(page.getByText('Search results', { exact: true })).toBeVisible();
    const top = Math.round((await box(searchField(page))).y);

    await drag(page, { x: 195, y: KEYBOARD_UP.height - 40 }, 200);
    await expect.poll(() => page.evaluate(() => window.scrollY), 'a drag on the results scrolls the page').toBeGreaterThan(0);
    expect(Math.round((await box(searchField(page))).y), 'the field stayed at the top').toBe(top);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await searchScreen(page).getByRole('button', { name: '+ Add your own exercise' }).tap();
    const panel = page.locator('[data-modal-panel]').last();
    await dialogSettled(panel);
    const overflow = await panel.evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(overflow, 'the dialog is taller than the space above the keyboard').toBeGreaterThan(0);
    const p = await box(panel);
    await drag(page, { x: p.x + p.width / 2, y: p.y + p.height - 30 }, 200);
    await expect.poll(() => panel.evaluate((el) => el.scrollTop), 'a drag inside the dialog scrolls it').toBeGreaterThan(0);
  });
});
