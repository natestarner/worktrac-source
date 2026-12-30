import { test, expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addPerson } from './support/people';
import { openPersonSheet } from './support/peopleList';
import { leaveAccountPages } from './support/accountPages';

// While a dialog is open the page behind it must not scroll, and once every dialog has closed it
// must scroll again -- whatever order they closed in. Deleting a person closes two at once: the
// person's sheet, and "Remove Sam?" on top of it. The sheet went first, the confirm restored the
// "locked" it had seen when it opened, and the page stayed frozen until the app was killed
// (TestFlight, 2026-11-30). The lock is now one CSS rule keyed on a dialog being in the page
// (index.css, `body:has([data-scroll-lock])`), so nothing remembers anything to restore.

// Phone-sized and short, so Profile and the person's sheet both have more than a screen to scroll.
test.use({ viewport: { width: 390, height: 560 } });

async function openProfile(page: Page) {
  await leaveAccountPages(page);
  await page.locator('.account-menu').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Profile' }).click();
}

// A real wheel over the page, not window.scrollTo: the lock stops a PERSON scrolling, and a script
// can scroll a locked page just fine, so only an input event tells the two apart. Chromium only:
// mobile WebKit (the `webkit` project is an iPhone) has no mouse wheel, and Playwright can't send it
// a finger drag either (the repo's drag specs use CDP, Chromium only). There, `pageLocked` below
// checks the lock itself -- the rule the bug left switched on -- which both engines run.
async function wheelScrollsPage(page: Page): Promise<boolean> {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.move(195, 300);
  await page.mouse.wheel(0, 400);
  return expect
    .poll(() => page.evaluate(() => window.scrollY), { timeout: 2000 })
    .toBeGreaterThan(0)
    .then(() => true, () => false);
}

// The lock as the browser applies it: index.css's `body:has([data-scroll-lock]) { overflow: hidden }`.
const pageLocked = (page: Page) => page.evaluate(() => getComputedStyle(document.body).overflowY === 'hidden');

test.describe('the page behind dialogs', () => {
  test('still scrolls after deleting a person from their sheet', async ({ page, request, browserName }) => {
    const wheel = browserName === 'chromium';
    await registerHousehold(page, request, 'Alex');
    await addPerson(page, 'Sam');
    await openProfile(page);
    await expect(page.getByTestId('people-list')).toBeVisible();
    // The guards that make the last assertions mean something: Profile scrolls to begin with, and
    // the lock really is on while a dialog is open (so "off" at the end is the lock lifting, not a
    // check that can't see it).
    expect(await pageLocked(page), 'Profile should not be locked before any dialog opens').toBe(false);
    if (wheel) expect(await wheelScrollsPage(page), 'Profile should scroll before any dialog opens').toBe(true);

    const sheet = await openPersonSheet(page, 'Sam');
    await expect.poll(() => pageLocked(page), { message: 'the open sheet should lock the page' }).toBe(true);
    await sheet.getByRole('button', { name: 'Remove Sam' }).click();
    await page.getByRole('dialog', { name: 'Remove Sam?' }).getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('people-list').getByRole('button', { name: 'Edit Sam', exact: true })).toHaveCount(0);

    await expect.poll(() => pageLocked(page), { message: 'the page stayed locked after both dialogs closed' }).toBe(false);
    if (wheel) expect(await wheelScrollsPage(page), 'the page stayed locked after both dialogs closed').toBe(true);
  });
});

test.describe('the page behind an open dialog', () => {
  // Shorter again, so the person's sheet is taller than the space it gets whatever its content.
  test.use({ viewport: { width: 390, height: 420 } });

  test('stays put while the dialog itself scrolls', async ({ page, request, browserName }) => {
    await registerHousehold(page, request, 'Alex');
    await addPerson(page, 'Sam');
    // Profile draws two things from reads that land after it opens: the "Sign in with" section
    // above the People list (nothing until its read arrives) and each person's login line. When
    // content appears above what is on screen, Chrome's scroll anchoring holds the screen still by
    // moving scrollY. So a read landing between `pageBefore` and the check below moved scrollY with
    // no wheel at all: 896 -> 1125 in the lower nightly (2026-12-02), and 902 -> 1075 locally with
    // the sign-in read held back 2.5s. Wait for both before measuring anything.
    const profileReads = Promise.all(
      ['/api/user/sign-in-methods', '/api/account/logins'].map((path) =>
        page.waitForResponse((r) => new URL(r.url()).pathname === path),
      ),
    );
    await openProfile(page);
    await profileReads;
    await expect(page.getByTestId('people-list')).toBeVisible();

    const sheet = await openPersonSheet(page, 'Sam');
    // Measured once the sheet has SETTLED: its entrance animation done and its login details in,
    // which arrive from the server after it opens. A one-shot read at 560px tall failed this guard
    // on lower (2 of 3 attempts, 2026-12-01) and 3 of 3 locally with that read delayed 1.5s.
    await expect
      .poll(() => sheet.evaluate((el) => el.getAnimations().length === 0 && el.scrollHeight > el.clientHeight + 20), {
        message: 'the sheet must be taller than the screen for this test to mean anything',
      })
      .toBe(true);

    // Both engines: the page is locked and the sheet is the thing that scrolls.
    expect(await pageLocked(page), 'the page behind the open sheet should be locked').toBe(true);
    expect(await sheet.evaluate((el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowY))).toBe(true);
    if (browserName !== 'chromium') return; // no wheel or drag to send in mobile WebKit; see wheelScrollsPage

    const pageBefore = await page.evaluate(() => window.scrollY);
    const box = (await sheet.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 300);

    await expect.poll(() => sheet.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(pageBefore);
  });
});

test('Return in the Add a person name field adds them', async ({ page, request }) => {
  await registerHousehold(page, request, 'Alex');
  await page.getByRole('button', { name: '+ Add person' }).click();
  const name = page.getByPlaceholder('Name', { exact: true });
  await name.fill('Sam');
  await name.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.person-pill-scroll').getByRole('button', { name: /Sam/ })).toBeVisible();
});
