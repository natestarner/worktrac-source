import { expect, test, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { closeNumbers, finishPage, numbersPage, openNumbers } from './support/timed';

// Leaving the timed routine player and coming back (phase 4). Minimizing never stops the run: the
// session bar becomes the playing bar (Nate, Dec 7) on every tab: one slim row with what is next and
// ONE button (Duet loop 4). Its pause pauses the run, and a tap on it, or a swipe up, opens the player
// where the run is. Nothing here touches the network, so it is the same with no signal as online.

const NAME = 'Zorp Circuit';

async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

function playingBar(page: Page) {
  return page.getByRole('region', { name: 'Routine playing' });
}

// A drag up from the bar's words, released well above the bar: the bar holds onto the pointer once
// it has moved, so letting go off the bar still counts (Duet loop 4 round 2).
async function swipeUp(page: Page) {
  const box = (await playingBar(page).boundingBox())!;
  const x = box.x + box.width * 0.35;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x, y - i * 15);
  await page.mouse.up();
}

forEachConnectivityMode<void>('the player minimizes to the playing bar and reopens where the run is, in every mode', {
  // Lie-fi: by the end of `assert` the queued start is waiting up to 30s between tries (queryClient.js's
  // retryDelay), and nothing tells the app that the signal is back.
  drainTimeout: 45_000,
  async setup(page, request) {
    test.slow(); // the run and the hold are played in real time, and lie-fi's outbox then waits out its next retry
    const email = await registerHousehold(page, request, 'Petra');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExercisesToRoutine(page, ['Run', 'Plank']);
    await builder.getByRole('switch', { name: 'Timed' }).check();
    await builder.getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
  },

  async navigate(page) {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(page.getByText(NAME, { exact: true })).toBeVisible();
  },

  async act(page) {
    await page.getByRole('button', { name: /^Start / }).click();
    const player = page.getByRole('region', { name: 'Routine player' });
    await expect(player.getByRole('heading', { name: 'Get ready' })).toBeVisible();
    await player.getByRole('button', { name: 'Minimize player' }).click();
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    // Back where it was started from, with the run in the bar.
    await expect(page).toHaveURL(/\/app\/routines$/);
    const bar = playingBar(page);
    await expect(bar).toBeVisible();
    // The mini player: where the run is going next, whichever segment the clock has reached.
    await expect(bar.getByText(/^Next: (Run|Plank|Finish)$/)).toBeVisible();

    // It stays on every tab.
    await openTab(page, 'History', /\/app\/history$/);
    await expect(playingBar(page)).toBeVisible();

    // No tray and no handle any more: one button for the moment, and a swipe up opens the player.
    await expect(playingBar(page).getByRole('button', { name: 'Show more' })).toHaveCount(0);
    await swipeUp(page);
    await expect(page).toHaveURL(/\/app\/play$/);
    await page.getByRole('region', { name: 'Routine player' }).getByRole('button', { name: 'Minimize player' }).click();
    await expect(page).toHaveURL(/\/app\/history$/);

    // Pause from the bar; the player opens paused, on the same step.
    await playingBar(page).getByRole('button', { name: 'Pause' }).click();
    await expect(playingBar(page).getByText('Paused', { exact: true })).toBeVisible();
    await playingBar(page).getByRole('button', { name: /Open player$/ }).click();
    await expect(page).toHaveURL(/\/app\/play$/);
    const player = page.getByRole('region', { name: 'Routine player' });
    await expect(player.getByText('Paused', { exact: true })).toBeVisible();
    await expect(player.getByRole('button', { name: 'Resume' })).toBeVisible();

    // The progress bar opens the whole routine, to read.
    await player.getByRole('button', { name: /Show the whole routine\.$/ }).click();
    const plan = page.getByRole('dialog', { name: NAME });
    await expect(plan.getByText('Run', { exact: true })).toBeVisible();
    await expect(plan.getByText('Plank', { exact: true })).toBeVisible();
    await plan.getByRole('button', { name: 'Close' }).click();
    // The bar is not drawn over the player.
    await expect(playingBar(page)).toBeHidden();

    // Past the run's first five seconds: a step left sooner counts as skipped, and a routine with nothing
    // done ends with no review.
    await player.getByRole('button', { name: 'Resume' }).click();
    await expect(player.getByRole('heading', { name: 'Run' })).toBeVisible({ timeout: 15_000 });
    await expect(player.getByRole('timer')).toHaveText(/^4:([0-4]\d|5[0-4])$/, { timeout: 15_000 });

    // End asks once, and the run waits for its review; the bar says so.
    await player.getByRole('button', { name: 'End', exact: true }).click();
    await page.getByRole('dialog', { name: `End ${NAME}?` }).getByRole('button', { name: 'End' }).click();
    await openNumbers(page);
    await numbersPage(page).getByRole('button', { name: 'Minimize player' }).click();
    await expect(playingBar(page).getByText(NAME, { exact: true })).toBeVisible();
    await expect(playingBar(page).getByText(/^Ended .* · not saved yet$/)).toBeVisible();
    // Discarded, nothing is left of it.
    await playingBar(page).getByRole('button', { name: 'Review' }).click();
    await closeNumbers(page);
    await finishPage(page).getByRole('button', { name: 'Discard' }).click();
    await page.getByRole('dialog', { name: 'Discard this routine?' }).getByRole('button', { name: 'Discard' }).click();
    await expect(page).toHaveURL(/\/app\/log$/);
    await expect(playingBar(page)).toHaveCount(0);
  },
});
