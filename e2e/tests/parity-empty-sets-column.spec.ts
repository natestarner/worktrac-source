import { expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, pickExercise, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// The empty sets column (Duet loop 4, option A). On the two-column layout (a phone or iPad held
// sideways) an exercise with no sets this session shows a quiet placeholder where the sets will go,
// and the first set replaces it with the list. The list is `displaySets`, which already folds in
// queued sets, so the swap is the same with no signal as online (log-screen.md).

// Landscape, inside the two-column query: (orientation: landscape) and (min-width: 640px) and
// (max-height: 900px).
test.use({ viewport: { width: 1024, height: 700 } });

const BENCH = 'Barbell Bench Press';

forEachConnectivityMode<void>('the empty sets column gives way to the first set, in every mode', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Imke');
  },

  async navigate(page) {
    await pickExercise(page, BENCH);
  },

  async act(page) {
    const placeholder = page.locator('.log-sets-empty');
    await expect(placeholder).toBeVisible();
    await expect(placeholder.getByText('Nothing logged yet', { exact: true })).toBeVisible();
    await expect(placeholder.getByText('Your sets show up here as you log them.', { exact: true })).toBeVisible();
    await expect(page.locator('.log-sets-list')).toHaveCount(0);
    await tapLogSet(page);
    // A first set's card stays up until dismissed, over the banner pinned-offline leaves through.
    await dismissPrCelebration(page);
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    await expect(page.locator('.log-sets-list')).toBeVisible();
    await expect(page.locator('.log-sets-list .set-number-circle')).toHaveText(['1']);
    await expect(page.locator('.log-sets-empty')).toHaveCount(0);
  },
});

// A phone held upright has one column: no placeholder is drawn there at all.
test('a phone held upright draws no empty sets column', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerHousehold(page, request, 'Imre');
  await pickExercise(page, BENCH);
  await expect(page.locator('.log-entry-card[data-ready="true"]')).toBeVisible();
  await expect(page.locator('.log-sets-empty')).toBeHidden();
});
