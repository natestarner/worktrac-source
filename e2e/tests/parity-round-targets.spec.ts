import { expect, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// A different weight and reps each round of a timed routine (V176): planned behind one switch in the
// builder, shown round by round by the player, filled in by the review. Playing and reviewing read only
// what the device holds, so they are the same in every mode. Planning is saving a routine, which is
// online-only, so it happens in setup.

const NAME = 'Zorp Pyramid';
const BENCH = 'Barbell Bench Press';
const PLAN = [
  ['95', '12'],
  ['115', '10'],
  ['135', '8'],
];

async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

const player = (page: Page) => page.getByRole('region', { name: 'Routine player' });
const review = (page: Page) => page.getByRole('region', { name: 'Routine review' });

forEachConnectivityMode<void>('each round shows and reviews its own planned numbers, in every mode', {
  // Six serial writes (the start, three sets, the run's end, the workout's end), each followed by a
  // History sync: 12 s of writes alone on lower's nightly of 2026-12-26, past the 15 s default with the
  // last sync on top. Same budget, for the same reason, as parity-family-start.
  drainTimeout: 45000,
  async setup(page, request) {
    const email = await registerHousehold(page, request, 'Petra');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExercisesToRoutine(page, [BENCH]);
    await builder.getByRole('switch', { name: 'Timed' }).check();
    await builder.getByRole('button', { name: 'More sets' }).click();
    await builder.getByRole('button', { name: 'More sets' }).click();
    await builder.getByRole('button', { name: /^Details: / }).click();
    const sheet = page.getByRole('dialog', { name: BENCH });
    await sheet.getByRole('button', { name: /^Add your targets/ }).click();
    await sheet.getByRole('switch', { name: 'Different weight and reps each set' }).check();
    for (const [i, [weight, reps]] of PLAN.entries()) {
      await sheet.getByLabel(new RegExp(`^Target weight, set ${i + 1}:`)).fill(weight);
      await sheet.getByLabel(new RegExp(`^Target reps, set ${i + 1}:`)).fill(reps);
    }
    await sheet.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(builder.getByText('95×12, 115×10, 135×8 lb', { exact: false })).toBeVisible();
    await builder.getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
    // Read back from the server, not the draft: it is what the player uses.
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await expect(page.getByText(NAME, { exact: true })).toBeVisible();
  },

  async navigate(page) {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(page.getByText(NAME, { exact: true })).toBeVisible();
  },

  async act(page) {
    await page.getByRole('button', { name: /^Start / }).click();
    await expect(player(page).getByRole('heading', { name: 'Get ready' })).toBeVisible();
    // The list: every round's numbers, the one under way bold.
    await player(page).getByRole('button', { name: /Show the whole routine/ }).click();
    const list = page.getByRole('dialog', { name: NAME });
    await expect(list.getByText('95×12, 115×10, 135×8 lb')).toBeVisible();
    await expect(list.locator('.plan-tag strong')).toHaveText('95×12');
    await list.getByRole('button', { name: 'Close' }).click();

    await player(page).getByRole('button', { name: /^Start now/ }).click();
    for (const [weight, reps] of PLAN) {
      await expect(player(page).getByText(`${weight} lb × ${reps}`).first()).toBeVisible();
      await player(page).getByRole('button', { name: /^Done/ }).click();
    }
    const finished = page.getByRole('button', { name: 'Review and save' });
    await finished.or(review(page)).first().waitFor();
    if (await finished.isVisible()) await finished.click();
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    await review(page).getByRole('button', { name: `${BENCH}, 95×12, 115×10, 135×8 lb. Edit` }).click();
    const sheet = page.getByRole('dialog', { name: BENCH });
    const split = sheet.getByRole('switch', { name: 'Different weight each round' });
    await expect(split).toBeChecked();
    await expect(sheet.getByLabel('Weight (lb), Round 2')).toHaveValue('115');
    // Off and on again loses nothing.
    await split.uncheck();
    await expect(sheet.getByLabel('Weight (lb), every round')).toHaveValue('95');
    await split.check();
    await expect(sheet.getByLabel('Weight (lb), Round 3')).toHaveValue('135');
    await sheet.getByLabel('Reps, Round 3').fill('6');
    await sheet.getByRole('button', { name: 'Done', exact: true }).click();
    await review(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/log$/);
    const done = page.getByRole('dialog', { name: 'End this workout?' });
    await done.getByRole('button', { name: 'End workout' }).click();
    const workoutDone = page.getByRole('dialog', { name: 'Workout done' });
    await workoutDone.getByRole('button', { name: 'Just me' }).click();
    await expect(workoutDone).toHaveCount(0);
  },

  async afterReconnect(page) {
    await openTab(page, 'History', /\/app\/history$/);
    await expect(page.getByText(NAME, { exact: false }).first()).toBeVisible({ timeout: 15000 });
    for (const set of [/^95\s?lb\s?×\s?12/, /^115\s?lb\s?×\s?10/, /^135\s?lb\s?×\s?6/]) {
      await expect(page.getByText(set).first()).toBeVisible();
    }
  },
});
