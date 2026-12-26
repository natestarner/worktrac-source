import { expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExercisesToRoutine, dismissPrCelebration, startNewRoutine, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';

const bar = (page: Page) => page.getByRole('region', { name: 'Workout in progress' });

// On a phone a self-paced routine's Next is in the bottom bar, on every tab (RoutineBar.jsx). It is
// the only Next there, so it has to be up before the first set and with no signal.
forEachConnectivityMode('the bottom bar carries a self-paced routine from tab to tab', {
  setup: async (page, request) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await registerHousehold(page, request, 'Bar');
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExercisesToRoutine(page, [BENCH, PRESS]);
    await page.getByRole('button', { name: 'Save routine' }).click();
    await page.getByRole('button', { name: /^Start / }).click();
    await expect(bar(page).getByText(`1 of 2 · Next: ${PRESS}`)).toBeVisible();
    await expect(page).toHaveURL(/\/log\/exercise\//);
    return {};
  },

  act: async (page) => {
    // The harness hands over on the Log page. The bar opens the exercise the routine is on.
    await bar(page).getByRole('button', { name: 'Open this exercise' }).click();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(bar(page).getByRole('img', { name: /^Rest / })).toBeVisible();

    await page.getByRole('link', { name: 'PRs' }).click();
    await bar(page).getByRole('button', { name: 'Next exercise' }).click();
  },

  assert: async (page) => {
    // The routine moved on and the person stayed where they were.
    await expect(bar(page).getByText('2 of 2 · Last one')).toBeVisible();
    await expect(page).toHaveURL(/\/app\/prs/);

    await bar(page).getByRole('button', { name: 'Open this exercise' }).click();
    const pictures = page.getByTestId('routine-pills');
    await expect(pictures.getByRole('button', { name: PRESS, exact: true })).toHaveAttribute('aria-current', 'step');
    await expect(pictures.getByRole('button', { name: `${BENCH}, done`, exact: true })).toBeVisible();

    // Not everything is done, so the card still says End routine and Finish is the bar's.
    await expect(page.getByRole('button', { name: 'Finish routine' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Finish routine' }).click();
    const ask = page.getByRole('dialog', { name: 'End Push Day?' });
    await expect(ask.getByText('1 of 2 done · 1 skipped', { exact: false })).toBeVisible();
    await ask.getByRole('button', { name: 'End routine only' }).click();
    await expect(bar(page).getByText('Workout in progress')).toBeVisible();
  },
});
