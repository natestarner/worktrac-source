import { expect, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// Saving a timed routine's review (phase 5). The review waits on the device (the Log tab says so),
// and Save is the ordinary durable log path: one queued set per ticked step, at the time its step
// ended, then Routine complete -- the routine's end question. Nothing in it asks the network, so it
// is the same with no signal as online, and the set reaches History once the outbox drains.
//
// The bench press has no target and Petra has never done it, so the review asks for its reps instead
// of saving 0 (a failed set, and a record from a weight lifted zero times): Save goes to the field,
// and the typed reps are what History shows.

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
    await page.getByRole('button', { name: 'New routine' }).click();
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExercisesToRoutine(page, ['Plank', 'Barbell Bench Press']);
    await builder.getByRole('checkbox', { name: 'Timed' }).check();
    await builder.getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
  },

  async navigate(page) {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(page.getByText(NAME, { exact: true })).toBeVisible();
  },

  async act(page) {
    await page.getByRole('button', { name: 'Start routine' }).click();
    const player = page.getByRole('region', { name: 'Routine player' });
    await expect(player.getByRole('heading', { name: 'Get ready' })).toBeVisible();
    await player.getByRole('button', { name: 'End', exact: true }).click();
    await page.getByRole('dialog', { name: `End ${NAME}?` }).getByRole('button', { name: 'End' }).click();

    // Ended before the step began: it waits, unticked. Minimizing leaves it on the device.
    await expect(review(page).getByRole('checkbox', { name: 'Log Plank' })).not.toBeChecked();
    await review(page).getByRole('button', { name: 'Minimize player' }).click();
    await openTab(page, 'Log', /\/app\/log$/);
    const banner = page.getByRole('region', { name: 'Routine to review' });
    await expect(banner.getByText(/^Unsaved routine from /)).toBeVisible();
    await banner.getByRole('button', { name: 'Review' }).click();

    await review(page).getByRole('checkbox', { name: 'Log Plank' }).check();
    await review(page).getByRole('checkbox', { name: 'Log Barbell Bench Press' }).check();
    const row = (name: string) => review(page).getByRole('listitem').filter({ hasText: name });
    // Never reached, so ticked by hand the hold takes its step's time.
    await expect(row('Plank').locator('.review-result')).toHaveText(/^\d+:\d\d$/);
    await expect(row('Barbell Bench Press').locator('.review-result')).toHaveText('Add reps');

    // Save asks for the reps rather than making them up.
    await review(page).getByRole('button', { name: 'Save', exact: true }).click();
    const reps = row('Barbell Bench Press').getByLabel('Reps');
    await expect(reps).toBeFocused();
    await expect(row('Barbell Bench Press').getByText('Add reps, or untick this step.', { exact: true })).toBeVisible();
    await reps.fill('8');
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
    // The reps typed in, and no weight recorded: never "0 lb × 0".
    await expect(page.getByText('—×8', { exact: true })).toBeVisible();
  },
});
