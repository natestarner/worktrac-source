import { expect, test, type Locator } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, logSetAt, pickExercise } from './support/exercises';

// The row over a list -- the search, then round buttons -- is one row, inside the panel, on History and
// PRs alike, down to the narrowest phone. jsdom computes no layout, so this file is what can hold that.
//
// Every claim here holds whatever the runner's font is, on purpose: the app's font falls through to a
// different substitute on every non-Apple platform, so "does this label fit" is only asked of the
// record picker, which is sized to its own widest option.

const WIDTHS = [320, 375, 402, 768];

const box = async (locator: Locator) => (await locator.boundingBox())!;

test.describe('The tools over History and PRs', () => {
  for (const width of WIDTHS) {
    test(`search and its round buttons share one row inside the panel at ${width}px`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 900 });
      await registerHousehold(page, request, 'Nate');
      await pickExercise(page, 'Barbell Bench Press');
      await logSetAt(page, 185, 8);
      await dismissPrCelebration(page);

      const screens = [
        { tab: 'History', buttons: ['Search by date', 'History actions'] },
        { tab: 'PRs', buttons: ['Sort: Most recent'] },
      ];
      for (const { tab, buttons } of screens) {
        await page.getByRole('link', { name: tab }).click();
        const search = page.getByLabel('Search exercises');
        await expect(search).toBeVisible();
        const field = await box(search);
        const middle = field.y + field.height / 2;
        // The panel's CONTENT box, not the viewport: a button in the panel's padding is still on screen
        // while visibly out of line with the list below.
        const right = await search.evaluate((el) => {
          const panel = el.closest('.tab-panel')!;
          return panel.getBoundingClientRect().right - parseFloat(getComputedStyle(panel).paddingRight);
        });

        let edge = field.x + field.width;
        for (const name of buttons) {
          const button = await box(page.getByRole('button', { name, exact: true }));
          expect([button.width, button.height], `${name} is a round 44px target`).toEqual([44, 44]);
          expect(Math.abs(button.y + button.height / 2 - middle), `${name} is in the search's row`).toBeLessThanOrEqual(1);
          expect(button.x, `${name} clears what is before it`).toBeGreaterThanOrEqual(edge);
          edge = button.x + button.width;
        }
        expect(edge, `${tab}'s row ends inside the panel`).toBeLessThanOrEqual(right + 1);
      }

      // The record decides what every number on the board means, so its name is never cut.
      const record = page.getByLabel('Record', { exact: true });
      const value = page.locator('.select-field', { has: record }).locator('.select-value-text');
      for (const measure of ['est1rm', 'bestSetVolume']) {
        await record.selectOption(measure);
        expect(await value.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      }
    });
  }
});
