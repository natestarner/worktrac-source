import { expect, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// Saving a timed routine's review (phase 5). The review waits on the device (the Log tab says so),
// and Save is the ordinary durable log path: one queued set per ticked step, at the time its step
// ended, then Routine complete -- the routine's end question. Nothing in it asks the network, so it
// is the same with no signal as online, and the set reaches History once the outbox drains.
//
// The bench press has no target and Petra has never done it, so the review marks its line (amber,
// "?") and never saves a made-up 0: the reps typed are saved, the weight left empty is saved as not
// recorded, and History shows exactly that (the review hand-off: marked, never required).

const NAME = 'Zorp Review';

async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

function review(page: Page) {
  return page.getByRole('region', { name: 'Routine review' });
}

forEachConnectivityMode<void>('a timed routine review waits on the Log tab and saves as sets, in every mode', {
  async setup(page, request) {
    const email = await registerHousehold(page, request, 'Petra');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExercisesToRoutine(page, ['Plank', 'Barbell Bench Press']);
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
    await player.getByRole('button', { name: 'End', exact: true }).click();
    await page.getByRole('dialog', { name: `End ${NAME}?` }).getByRole('button', { name: 'End' }).click();

    // Ended before the step began: it waits, every line Skipped. Minimizing leaves it on the device.
    await expect(review(page).getByRole('button', { name: 'Plank, Skipped. Edit' })).toBeVisible();
    await review(page).getByRole('button', { name: 'Minimize player' }).click();
    await openTab(page, 'Log', /\/app\/log$/);
    const banner = page.getByRole('region', { name: 'Routine to review' });
    await expect(banner.getByText(/^Unsaved routine from /)).toBeVisible();
    await banner.getByRole('button', { name: 'Review' }).click();

    // Each line opens its sheet; turned back on, the hold takes its step's time.
    const sheet = (name: string) => page.getByRole('dialog', { name });
    await review(page).getByRole('button', { name: 'Plank, Skipped. Edit' }).click();
    await sheet('Plank').getByRole('button', { name: 'Save this after all' }).click();
    await sheet('Plank').getByRole('button', { name: 'Done', exact: true }).click();
    await expect(review(page).getByRole('button', { name: /^Plank, \d+:\d\d\. Edit$/ })).toBeVisible();

    // Nobody knows the bench's numbers: marked, never required. The reps typed, the weight left empty.
    await review(page).getByRole('button', { name: 'Barbell Bench Press, Skipped. Edit' }).click();
    const bench = sheet('Barbell Bench Press');
    await bench.getByRole('button', { name: 'Save this after all' }).click();
    await expect(bench.getByText('Fill in what you know. A blank saves as not recorded.', { exact: true })).toBeVisible();
    await bench.getByLabel('Reps', { exact: true }).fill('8');
    await bench.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      review(page).getByRole('button', { name: 'Barbell Bench Press, missing lb × 8, no weight yet. Add' }),
    ).toBeVisible();
    await expect(review(page).getByText('Blanks are fine to leave', { exact: true })).toBeVisible();

    // Save always saves: the weight goes in as not recorded.
    await review(page).getByRole('button', { name: 'Save', exact: true }).click();
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    await expect(page).toHaveURL(/\/app\/log$/);
    const done = page.getByRole('dialog', { name: `End ${NAME}?` });
    await expect(done.getByText(/^2 of 2 done/)).toBeVisible();
    await done.getByRole('button', { name: 'End routine & workout' }).click();
    // A household of one is asked who else trains (EndWorkoutSheet): the workout's card was shown.
    const workoutDone = page.getByRole('dialog', { name: 'Workout done' });
    await workoutDone.getByRole('button', { name: 'Just me' }).click();
    await expect(workoutDone).toHaveCount(0);
    // Saved or discarded, the review no longer waits.
    await expect(page.getByRole('region', { name: 'Routine to review' })).toHaveCount(0);
  },

  // The set reached the server, in the routine's workout, at its own time.
  async afterReconnect(page) {
    await openTab(page, 'History', /\/app\/history$/);
    await expect(page.getByText(NAME, { exact: false }).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Plank', { exact: true }).first()).toBeVisible();
    // The reps typed in, and no weight recorded: never "0 lb × 0". Only what was recorded is shown
    // (Duet loop 5, N1), with the step's time after it when the player kept one.
    await expect(page.getByText(/^8 reps( · \d+:\d\d)?$/).first()).toBeVisible();
  },
});
