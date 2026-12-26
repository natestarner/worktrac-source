import { expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, pickExercise, tapLogSet, closeSearch, searchFor, workoutBar } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

const EXERCISE = 'Barbell Bench Press';

// See parity-active-loop.spec.ts -- the picker filters CLIENT-SIDE over the single `exercises`
// query, so a mode entered before the boot warm finished leaves it permanently empty. Pay that
// online and explicitly, or the test measures the warm race instead of the flow. Without it this
// spec timed out in `navigate` under full-suite load (issue #189); holding `GET /api/exercises`
// past mode entry reproduces that every time ("No exercises match"), and this step removes it.
async function warmCatalog(page: Page) {
  await searchFor(page, EXERCISE);
  await expect(page.getByRole('button', { name: EXERCISE, exact: true })).toBeVisible();
  await closeSearch(page);
}

// The session bar is the app's bottom chrome: it carries the exercise logged last, how many sets of
// it, the start time, the rest readout, and the only "End workout" control. It replaced an in-flow banner at the top of the
// Log tab and a floating rest-timer pill.
//
// It has to appear the moment a set is logged in EVERY connectivity mode, because it is driven off
// the same `liveSession` cache entry the old banner was -- including the PROVISIONAL
// `{ id: null, startedAt: <clientLoggedAt> }` that logSetMutation.onMutate seeds while nothing has
// reached the server. Nothing here branches on connectivity, and the assertion below must never
// grow such a branch: `contextSessionId` stays null for a person's whole outage, so a bar that
// waited on a real session id would simply be absent for the entire time, and with it the only way
// to end the workout.
//
// The rest timer half is client-side wall-clock with no network dependency at all -- which is
// exactly why it is asserted here rather than argued in a comment.
forEachConnectivityMode<{ personName: string }>('session bar appears with the rest timer when a set is logged', {
  setup: async (page, request) => {
    const personName = 'Bar';
    await registerHousehold(page, request, personName);
    await warmCatalog(page);
    return { personName };
  },

  navigate: async (page) => {
    await pickExercise(page, EXERCISE);
  },

  act: async (page) => {
    await tapLogSet(page);
    await dismissPrCelebration(page);
  },

  assert: async (page) => {
    // The bar, with an honest start time -- offline that comes from clientLoggedAt, not from a
    // server round trip that has not happened.
    await expect(workoutBar(page)).toContainText(/1 set\s*· since \d/);
    await expect(workoutBar(page).getByText(EXERCISE, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'End workout' })).toBeVisible();

    // The rest readout, counting up. Bare digits by design (a visible "Rest" would substring-collide
    // with Settings' "Rest timer" toggle), so it is selected by its role="img" accessible name.
    await expect(page.getByRole('img', { name: /^Rest [0-9]/ })).toBeVisible();

    // And the ring on this person's own pill, which is the household-visible half of the same
    // timer. Both are role="img" badges folded into their container's accessible name.
    await expect(
      page.locator('.person-pill-scroll').getByRole('button', { name: /Bar/ }).getByRole('img', { name: /^Resting$/ }),
    ).toBeVisible();
  },

  afterReconnect: async (page) => {
    // Once the create-session round trip lands, the same bar is now backed by a REAL session id.
    // The user-visible result must be indistinguishable from the provisional one it replaced --
    // this is the half `assert` cannot see while degraded.
    await expect(workoutBar(page)).toContainText(/1 set\s*· since \d/);
    await expect(page.getByRole('button', { name: 'End workout' })).toBeVisible();
  },
});

// It is the way back to what you were doing, from any tab, and it follows someone alternating two exercises:
// History lists the second one last, because it was started second, so this is red if the bar reads that.
forEachConnectivityMode<object>('the session bar follows the last exercise, and goes back to it', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Alt');
    await warmCatalog(page);
    return {};
  },

  navigate: async (page) => {
    await pickExercise(page, EXERCISE);
  },

  act: async (page) => {
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await page.getByRole('button', { name: '← Log' }).click();
    await pickExercise(page, 'Chin-up');
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(workoutBar(page).getByText('Chin-up', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '← Log' }).click();
    await pickExercise(page, EXERCISE);
    await tapLogSet(page);
    await dismissPrCelebration(page);
  },

  assert: async (page) => {
    const bar = workoutBar(page);
    await expect(bar.getByText(EXERCISE, { exact: true })).toBeVisible();
    await expect(bar).toContainText('2 sets');
    await page.getByRole('link', { name: 'History' }).click();
    await bar.getByRole('button', { name: 'Open this exercise' }).click();
    await expect(page.locator('.exercise-detail-name', { hasText: EXERCISE })).toBeVisible();
  },

  afterReconnect: async (page) => {
    await expect(workoutBar(page).getByText(EXERCISE, { exact: true })).toBeVisible();
    await expect(workoutBar(page)).toContainText('2 sets');
  },
});
