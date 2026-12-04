import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';

// A modal never closes on a backdrop tap. This app is used one-handed on an iPad mid-set, where a
// stray thumb on the scrim used to discard a half-built routine or an unsaved note with no
// confirmation and no undo. Closing is always deliberate now: the header X, a footer button, or
// Escape.
//
// Covered here rather than only in Modal.test.jsx because the thing that regressed in the unit
// test's absence would be a call site quietly reinstating a click handler on the scrim, and
// because the scrim is a real portal element with real pointer-event behaviour.
test.describe('Modal dismissal', () => {
  // The scrim is the dialog's own parent -- the fixed, full-viewport overlay it is centred in.
  // Clicking at position 4,4 lands in its top-left corner, well clear of any dialog.
  async function clickOutside(page) {
    await page.getByRole('dialog').locator('..').click({ position: { x: 4, y: 4 } });
  }

  test('clicking outside a modal leaves it open, and the X closes it', async ({ page, request }) => {
    await registerHousehold(page, request, 'Emerson');

    await page.getByRole('button', { name: '+ Add person' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await clickOutside(page);
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
  });

  test('Escape still closes a modal', async ({ page, request }) => {
    await registerHousehold(page, request, 'Flynn');

    await page.getByRole('button', { name: '+ Add person' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();

    // The one keyboard exit from a focus-trapped dialog -- removing it along with the backdrop
    // would leave a keyboard user with no way out at all.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  // (A half-built routine was this file's example of what a stray tap lost. The routine builder is
  // a page now, its work kept as a draft: routines.spec.ts's "leaving for another tab".)

  // Regression test for docs/incidents/2026-08-10-sticky-modal-header-clips-first-field.md: the
  // header is position:sticky with a z-index, which paints above ordinary flow content regardless
  // of DOM order. An exact (0px) touching boundary between the header and the first field below it
  // let a real browser's sub-pixel rasterization clip the field's top border -- invisible in a
  // getBoundingClientRect check (the boxes were merely adjacent, not overlapping) and invisible in
  // a headless-browser screenshot review, which is exactly how it survived one already-"verified"
  // fix. This can't assert on the rasterization artifact itself, only on the thing that prevents
  // it: a real, non-zero gap. Regressing that gap back toward 0 is the bug shape to catch here.
  test('the sticky header never touches the first field below it', async ({ page, request }) => {
    await registerHousehold(page, request, 'Harlow');

    await page.getByRole('button', { name: '+ Add person' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const gap = await dialog.evaluate((dialogEl) => {
      const header = dialogEl.firstElementChild as HTMLElement;
      const field = dialogEl.querySelector('input, textarea') as HTMLElement;
      return field.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
    });

    // Not an exact pixel assertion (the token values are a design choice, not an invariant) --
    // just a floor comfortably above 0 so a future edit can't silently collapse the gap this bug
    // exploited.
    expect(gap).toBeGreaterThanOrEqual(8);
  });
});
