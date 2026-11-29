import { Locator, Page, expect } from '@playwright/test';
import { closeSearch, logSetButton, searchFor, searchScreen, searchTrigger } from './support/exercises';
import { registerHousehold } from './support/auth';
import { forEachConnectivityMode } from './support/parity';

// PARITY: exercise search draws each library exercise's thumbnail beside it, with the muscles it
// mainly works under its name, the same in every mode. The key arrives with the cached catalog
// (V110/V111) and the file is the app's own (public/exercise-images/), so nothing here waits on the
// server. Tapping the picture chooses the exercise, like tapping its name.
//
// Every mode draws a picture this page has already shown, which is the claim: pictures are cached
// as they are seen (vite.config.js). That the service worker really keeps one across a cold boot
// with no network, and that one never seen is the placeholder rather than a broken image, needs the
// worker the dev server doesn't run: offline-durability.spec.ts (test:pwa).

function result(page: Page, name: string) {
  return searchScreen(page).getByRole('button', { name, exact: true });
}

// The thumbnail actually painted a picture: an <img> that finished loading with real pixels, not
// the placeholder and not a broken image.
async function expectDrawing(row: Locator, file: string) {
  const thumb = row.locator('.exercise-thumb');
  await expect(thumb).toHaveAttribute('data-thumb', 'image');
  const img = thumb.locator('img');
  await expect(img).toHaveAttribute('src', `/exercise-images/${file}.webp`);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
}

forEachConnectivityMode<void>('exercise search shows each exercise\'s drawing in any mode', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Ostrowski');
    // Warm the catalog, and draw the picture once, online.
    await searchFor(page, 'Barbell Bench Press');
    await expectDrawing(result(page, 'Barbell Bench Press'), 'barbell-bench-press');
    await closeSearch(page);
  },
  navigate: async (page) => {
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await expect(searchTrigger(page)).toBeVisible();
  },
  act: async (page) => {
    await searchFor(page, 'Barbell Bench Press');
  },
  assert: async (page) => {
    const bench = result(page, 'Barbell Bench Press');
    await expect(bench).toBeVisible();
    await expectDrawing(bench, 'barbell-bench-press');
    await expect(bench.locator('.exercise-result-detail')).toHaveText('Chest');

    // The picture is part of the row's button: tapping it opens the exercise.
    await bench.locator('.exercise-thumb').click();
    await expect(logSetButton(page)).toBeVisible();
    await expect(page.getByText('Barbell Bench Press', { exact: true }).first()).toBeVisible();
  },
});
