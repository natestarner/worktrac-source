import { Locator, Page, expect } from '@playwright/test';
import { backToPicker, logSetButton, pickExercise, searchTrigger } from './support/exercises';
import { registerHousehold } from './support/auth';
import { forEachConnectivityMode } from './support/parity';

// PARITY: the exercise's picture follows it from search onto the Log page (2026-12-16) -- on the
// person's own list (each chip), beside the name on the exercise screen, and at the top of the
// About sheet -- the same in every mode. The key rides on the cached catalog (the person's own list
// carries none, so every one of these looks it up there) and the file is the app's own
// (public/exercise-images/), so nothing here waits on the server. Tapping the picture beside the
// name opens the About sheet.
//
// Every mode draws a picture this page has already shown, which is the claim: pictures are cached
// as they are seen (vite.config.js). That the service worker keeps one across a cold boot with no
// network is offline-durability.spec.ts's (test:pwa); this dev server runs no worker.

const BENCH = 'Barbell Bench Press';
const FILE = 'barbell-bench-press';

// The thumbnail actually painted a picture: an <img> that finished loading with real pixels, not
// the placeholder and not a broken image.
async function expectDrawing(scope: Locator) {
  const thumb = scope.locator('.exercise-thumb');
  await expect(thumb).toHaveAttribute('data-thumb', 'image');
  const img = thumb.locator('img');
  await expect(img).toHaveAttribute('src', `/exercise-images/${FILE}.webp`);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
}

function chip(page: Page) {
  return page.getByRole('button', { name: BENCH, exact: true });
}

forEachConnectivityMode<void>('the Log page shows each exercise\'s picture in any mode', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Lindqvist');
    // Open Bench from search (which warms the catalog and draws the picture once, online) and
    // favorite it, so it is on the person's own list.
    await pickExercise(page, BENCH);
    await expect(logSetButton(page)).toBeVisible();
    await page.getByRole('button', { name: 'Add to favorites' }).click();
    await expect(page.getByRole('button', { name: 'Remove from favorites' })).toBeVisible();
    // Back to the Log page, so the Log tab (where every mode starts) opens the list, not Bench.
    await backToPicker(page);
    await expectDrawing(chip(page));
  },
  navigate: async (page) => {
    await expect(searchTrigger(page)).toBeVisible();
  },
  act: async (page) => {
    await chip(page).click();
  },
  assert: async (page) => {
    // The chip had its picture: assert on the way back below, once the screen is up.
    const head = page.locator('.exercise-detail-head');
    await expect(head.locator('.exercise-detail-name')).toHaveText(BENCH);
    await expectDrawing(head);

    // A tap on the picture opens the About sheet, which carries the picture too.
    await head.locator('.exercise-detail-picture').click();
    const sheet = page.getByRole('dialog', { name: BENCH });
    await expect(sheet).toBeVisible();
    await expectDrawing(sheet.locator('.exercise-about-head'));
    await expect(sheet.getByText('Chest', { exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toBeHidden();

    // And the chip on the Log page.
    await backToPicker(page);
    await expectDrawing(chip(page));
  },
});
