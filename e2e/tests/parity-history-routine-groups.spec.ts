import { expect, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import {
  addExercisesToRoutine,
  addExerciseToRoutine,
  backToPicker,
  dismissPrCelebration,
  pickExercise,
  routineBuilder,
  startNewRoutine,
  tapLogSet,
} from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { routineCard } from './support/routineCards';

// What a workout's History card says about routines (Nate, 2026-12-23): headed by its date, the
// routine's exercises under its name, and what was logged outside it under "Also in this workout".

const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';
const SQUAT = 'Barbell Back Squat';
const TIMED = 'Zorp Circuit';

// A tab tap straight after reconnecting, retried until the screen changes (parity-routine-start says
// why: the sync strip coming or going can move the tab bar under the tap).
async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

// Log one set of an exercise opened from the exercise list, the way a self-paced routine is often done.
async function logFromTheList(page: Page, name: string) {
  await pickExercise(page, name);
  await tapLogSet(page);
  await dismissPrCelebration(page);
  await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
}

forEachConnectivityMode<void>('History groups the routine and what was added to it, in every mode', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Gwen');
    await openTab(page, 'Routines', /\/app\/routines$/);
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, BENCH);
    await addExerciseToRoutine(page, PRESS);
    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByText('Not done yet', { exact: true })).toBeVisible();
  },

  navigate: async (page) => {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(routineCard(page, 'Push Day')).toBeVisible();
  },

  act: async (page) => {
    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
    // One exercise that is not in the routine, then one that is, both from the exercise list.
    await backToPicker(page);
    await logFromTheList(page, SQUAT);
  },

  assert: async (page) => {
    await backToPicker(page);
    await logFromTheList(page, PRESS);
  },

  afterReconnect: async (page) => {
    await openTab(page, 'History', /\/app\/history$/);
    const card = page.locator('.history-card').first();
    await expect(card.getByRole('heading', { name: 'Today' })).toBeVisible({ timeout: 15000 });
    const groups = card.locator('.history-group');
    await expect(groups).toHaveCount(2, { timeout: 15000 });
    await expect(groups.nth(0)).toContainText('Push Day');
    await expect(groups.nth(0)).toContainText(BENCH);
    await expect(groups.nth(0)).toContainText(PRESS);
    await expect(groups.nth(1)).toContainText('Also in this workout');
    await expect(groups.nth(1)).toContainText(SQUAT);
    // The line beside the routine's exercises (Nate, 2026-12-28), and none beside the added one.
    const hasLine = (el: Element) => getComputedStyle(el, '::before').width === '3px';
    expect(await groups.nth(0).evaluate(hasLine)).toBe(true);
    expect(await groups.nth(1).evaluate(hasLine)).toBe(false);
  },
});

async function saveRoutine(page: Page, name: string, exercises: string[]) {
  await openTab(page, 'Routines', /\/app\/routines$/);
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill(name);
  await addExercisesToRoutine(page, exercises);
  await page.getByRole('button', { name: 'Save routine' }).click();
  await expect(routineCard(page, name)).toBeVisible();
}

// Each set belongs to the routine it was logged in: a second routine's sets of an exercise used to be
// drawn under the first routine that had it (regression report, 2026-12-26, bug 6).
forEachConnectivityMode<void>('an exercise done in two routines is listed under both, in every mode', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Ines');
    await saveRoutine(page, 'Push Day', [BENCH, SQUAT]);
    await saveRoutine(page, 'Heavy Day', [PRESS, BENCH]);
  },

  navigate: async (page) => {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(routineCard(page, 'Heavy Day')).toBeVisible();
  },

  act: async (page) => {
    await page.getByRole('button', { name: 'Start Push Day' }).click();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'End routine' }).click();
    await page.getByRole('dialog', { name: 'End Push Day?' }).getByRole('button', { name: 'End routine only' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  },

  assert: async (page) => {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await page.getByRole('button', { name: 'Start Heavy Day' }).click();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
    const bench = page.getByRole('region', { name: 'Routine: Heavy Day' }).getByRole('button', { name: BENCH });
    await bench.click();
    await expect(bench).toHaveAttribute('aria-current', 'step');
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 2', { exact: true })).toBeVisible();
  },

  afterReconnect: async (page) => {
    await openTab(page, 'History', /\/app\/history$/);
    const groups = page.locator('.history-card').first().locator('.history-group');
    await expect(groups).toHaveCount(2, { timeout: 15000 });
    await expect(groups.nth(0).locator('.history-group-name')).toHaveText('Push Day');
    await expect(groups.nth(0).locator('.history-entry-name')).toHaveText([BENCH]);
    await expect(groups.nth(1).locator('.history-group-name')).toHaveText('Heavy Day');
    await expect(groups.nth(1).locator('.history-entry-name')).toHaveText([PRESS, BENCH], { timeout: 15000 });
  },
});

forEachConnectivityMode<void>('a routine ended before anything was done has no review and leaves no name on the workout, in every mode', {
  setup: async (page, request) => {
    const email = await registerHousehold(page, request, 'Hugo');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await openTab(page, 'Routines', /\/app\/routines$/);
    await startNewRoutine(page);
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(TIMED);
    await addExercisesToRoutine(page, ['Run', 'Plank']);
    await builder.getByRole('switch', { name: 'Timed' }).check();
    await builder.getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
  },

  navigate: async (page) => {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(page.getByText(TIMED, { exact: true })).toBeVisible();
  },

  act: async (page) => {
    await page.getByRole('button', { name: /^Start / }).click();
    const player = page.getByRole('region', { name: 'Routine player' });
    await player.getByRole('button', { name: 'End', exact: true }).click();
    await page.getByRole('dialog', { name: `End ${TIMED}?` }).getByRole('button', { name: 'End' }).click();
    // Nothing to look over, so nothing to discard either.
    await expect(page).toHaveURL(/\/app\/log$/);
    await expect(page.getByRole('region', { name: 'Routine to review' })).toHaveCount(0);
  },

  assert: async (page) => {
    await logFromTheList(page, SQUAT);
  },

  afterReconnect: async (page) => {
    await openTab(page, 'History', /\/app\/history$/);
    const card = page.locator('.history-card').first();
    await expect(card).toContainText(SQUAT, { timeout: 15000 });
    await expect(card).not.toContainText(TIMED, { timeout: 15000 });
    await expect(card.locator('.history-group-label')).toHaveCount(0);
  },
});
