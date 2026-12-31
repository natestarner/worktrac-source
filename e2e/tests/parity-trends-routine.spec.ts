import { expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, logSetAt, startNewRoutine } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { openTrends, routineCount, routineExercises, routinesCard } from './support/trends';

const BENCH = 'Barbell Bench Press';
const ROUTINE = 'Push Day';

// "Your routines" on Trends and a routine's own page are worked out on the device from History, the time under way
// included: how often, what is up, each time, and the ways in and back. One path, whatever the connection.

async function doRoutine(page: Page, weight: number) {
  await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
  await page.getByRole('button', { name: /^Start / }).click();
  await expect(page.getByRole('region', { name: /^Routine: / })).toBeVisible();
  await logSetAt(page, weight, 5);
}

async function expectTheRoutineAndItsPage(page: Page) {
  await openTrends(page);
  const row = routinesCard(page).getByRole('button', { name: new RegExp(`^${ROUTINE}`) });
  await expect(row).toContainText('Twice · done today');
  await expect(row).toContainText('1 of 1 exercise up');

  await row.click();
  await expect(page).toHaveURL(/\/app\/trends\/routine\/\d+$/);
  await expect(routineCount(page)).toHaveText('2 times');
  await expect(page.getByTestId('routine-each-time').getByRole('listitem')).toHaveCount(2);

  // An exercise, and Back to the routine, which offers the way back to where it was opened from.
  await routineExercises(page).getByRole('button', { name: new RegExp(`^${BENCH}`) }).click();
  await expect(page).toHaveURL(/\/app\/trends\/exercise\//);
  await page.getByRole('button', { name: '← Routine' }).click();
  await expect(routineCount(page)).toHaveText('2 times');

  // A week's workouts in History, and Back with that week still picked.
  await page.getByRole('button', { name: /^Week of .*: 2 times$/ }).click();
  const reading = page.getByTestId('routine-times').getByRole('button', { name: /twice$/ });
  await reading.click();
  await expect(page).toHaveURL(/\/app\/history/);
  await expect(page.locator('#main-content')).toContainText(BENCH);
  await page.getByRole('button', { name: `← Back to ${ROUTINE}` }).click();
  await expect(reading).toBeVisible();
  await page.getByRole('button', { name: '← Trends' }).click();
  await expect(routinesCard(page)).toBeVisible();
}

forEachConnectivityMode<void>('a routine’s progress reads the same in any mode', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Ottilie');
    await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill(ROUTINE);
    await addExerciseToRoutine(page, BENCH);
    await page.getByRole('button', { name: 'Save routine' }).click();

    // The first time, and its workout, over and in History before any mode cuts the network.
    await doRoutine(page, 135);
    await page.getByRole('region', { name: /^Routine: / }).getByRole('button', { name: /routine$/ }).last().click();
    await page.getByRole('dialog').getByRole('button', { name: 'End workout' }).click();
    await page.getByRole('dialog', { name: 'Workout done' }).getByRole('button', { name: 'Done', exact: true }).click();
    await openTrends(page);
    await expect(routinesCard(page)).toContainText('Once');
    await page.waitForLoadState('networkidle');
  },
  act: (page) => doRoutine(page, 145),
  assert: (page) => expectTheRoutineAndItsPage(page),
  afterReconnect: async (page) => {
    await page.reload();
    await expectTheRoutineAndItsPage(page);
  },
});
