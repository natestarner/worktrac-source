import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { goHardOffline, goOnline } from './support/offline';
import { leaveAccountPages } from './support/accountPages';

// The handbook is a static reading surface -- no queries, no writes, no connectivity branch -- so
// it earns no row on .claude/rules/resilience.md's register. What does need proving is that it is
// genuinely reachable and readable with no network, since "works in the basement" is the whole
// reason it is a route in the app rather than a page on the marketing site.
//
// The cold-boot half of that (a hard refresh with no network, served by the service worker) lives
// in offline-durability.spec.ts, which runs against a production build under
// playwright.pwa.config.ts. This file covers the in-session half, which the default dev-server
// project can prove.
//
// NOT covered here, deliberately: that the handbook's Trends copy matches the chart "?" panel's.
// Both render `EXERCISE_METRICS[…].dotMeaning` from the same module -- HelpTab.test.jsx asserts the
// handbook side across every metric and chartHelp.test.js asserts the ChartHelp side, so an e2e
// would need a seeded exercise and a metric switch to re-prove something two unit tests already
// pin. The tab-switching cost is real; the added confidence is not.

async function openHelp(page) {
  await page.locator('.account-menu').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Help' }).click();
  await expect(page).toHaveURL(/\/app\/help/);
}

// The handbook's own contents links repeat tab names ("Routines", "History", "Trends"), and the
// tab bar is on screen at the same time -- so an unscoped getByRole('link') is a strict-mode
// violation waiting to happen. Always reach the contents through its own landmark.
function contents(page) {
  return page.getByRole('navigation', { name: 'Handbook contents' });
}

// The sections fold since Duet loop 5 (N18): only the heading of a closed section is on screen, and
// its body opens from the heading's button (named by the section's title).
async function openSection(page, title: string) {
  const fold = page.getByRole('button', { name: title, exact: true });
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
}

test.describe('Handbook', () => {
  test('reaches the handbook from the profile dropdown, directly above Contact Us', async ({ page, request }) => {
    await registerHousehold(page, request, 'Thackeray');

    await page.locator('.account-menu').getByRole('button').click();
    const items = await page.getByRole('menuitem').allTextContents();
    // Adjacency is the claim: answer it yourself, then ask a human.
    expect(items.indexOf('Contact us') - items.indexOf('Help')).toBe(1);

    await page.getByRole('menuitem', { name: 'Help' }).click();
    await expect(page).toHaveURL(/\/app\/help/);
    await expect(page.getByRole('heading', { name: 'Huddle Handbook' })).toBeVisible();
  });

  test('a contents link jumps to that section instead of leaving the page', async ({ page, request, isMobile }) => {
    // At phone width the contents fold into a closed "Jump to a section" <details> (HelpTab.jsx),
    // deliberately; this spec drives the desktop layout, where the list is always open.
    test.skip(isMobile, 'drives the desktop contents list; phones fold it into "Jump to a section"');
    await registerHousehold(page, request, 'Bronte');
    await openHelp(page);

    await contents(page).getByRole('link', { name: 'Routines', exact: true }).click();

    // Still on the handbook -- these are in-page anchors, not routes.
    await expect(page).toHaveURL(/\/app\/help#routines/);
    const heading = page.getByRole('heading', { name: 'Routines', exact: true });
    await expect(heading).toBeVisible();

    // scroll-margin-top has to clear the sticky chrome, or the anchored heading parks underneath
    // the tab bar and the reader lands mid-paragraph on the wrong section. jsdom computes no
    // layout, so this is the only place it can be asserted. Verified non-vacuous: setting
    // .help-section's scroll-margin-top to 0 lands the heading at y=32.9 against a floor of 56.
    const chrome = await page.locator('.page-topbar').boundingBox();
    const box = await heading.boundingBox();
    expect(chrome).not.toBeNull();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(chrome!.y + chrome!.height);
  });

  // ARRIVING at a section id, rather than clicking through to it. The ids are advertised as deep
  // links in HelpTab.jsx's own header, and neither entry path scrolled on its own: a full load
  // looks for #plan before React has rendered it and does not retry, and a client-side <Link>
  // never scrolls at all. So "How Free and Plus differ" opened the handbook at the top of a very
  // long page -- measured, the target heading sat at y=12447 with scrollY still 0.
  //
  // Asserted the same way as the contents-link test above: the heading must clear the sticky
  // chrome, not merely exist. "Visible" is not the claim -- the whole page is in the DOM, so a
  // heading twelve thousand pixels down is "visible" to a query and useless to a reader.
  test('deep-linking to a section lands on it, not at the top of the page', async ({
    page,
    request,
  }) => {
    await registerHousehold(page, request, 'Curie');
    await page.goto('/app/help#plan');

    const heading = page.getByRole('heading', { name: 'Plans', exact: true });
    await expect(heading).toBeVisible();

    const chrome = await page.locator('.page-topbar').boundingBox();
    const box = await heading.boundingBox();
    expect(chrome).not.toBeNull();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(chrome!.y + chrome!.height);

    // And it must actually have scrolled, rather than the section happening to be near the top.
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });

  test('the whole handbook is readable with no connection', async ({ page, request }) => {
    await registerHousehold(page, request, 'Villanueva');
    await openHelp(page);
    await expect(page.getByRole('heading', { name: 'Huddle Handbook' })).toBeVisible();

    // Navigate away, drop the network, then come back through the menu -- so this proves the route
    // is reachable offline, not merely that an already-painted page survived.
    await leaveAccountPages(page);
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await goHardOffline(page);
    await openHelp(page);

    await expect(page.getByRole('heading', { name: 'Huddle Handbook' })).toBeVisible();
    // A section from the far end of the page, and a sentence from inside it: the content ships in
    // the bundle rather than being fetched, so none of it depends on the network.
    await expect(page.getByRole('heading', { name: 'Losing the connection' })).toBeVisible();
    await openSection(page, 'PRs');
    await expect(page.getByText(/estimated 1RM = weight/)).toBeVisible();

    await goOnline(page);
  });

  // The install section offers the App Store listing named by /me's client.appStoreUrl
  // (NATIVE_APP_STORE_URL), and only Add to Home Screen when there is none. Both halves set the
  // listing explicitly on the real /me reply, because environments differ: the local stack sets
  // none, lower and production set the real one. Relying on the backend's own answer for the
  // no-listing half failed every run on lower, which (correctly) showed the link.
  test('the install section links to the App Store only when a listing is configured', async ({ page, request }) => {
    const listing = 'https://apps.apple.com/us/app/huddle-workout-tracker/id6826555272';
    let appStoreUrl: string | null = listing;
    await page.route('**/api/auth/me', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({ response, json: { ...body, client: { ...body.client, appStoreUrl } } });
    });
    await registerHousehold(page, request, 'Okonkwo');
    await openHelp(page);
    await openSection(page, 'Setting up your household');

    await expect(page.getByRole('heading', { name: 'Put it on your phone' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Huddle from the App Store' })).toHaveAttribute('href', listing);
    await expect(page.getByText(/no app store/i)).toHaveCount(0);

    // Same household, a fresh load whose /me names no listing: no link, only Add to Home Screen.
    appStoreUrl = null;
    await page.reload();
    await openSection(page, 'Setting up your household');
    await expect(page.getByRole('heading', { name: 'Put it on your phone' })).toBeVisible();
    await expect(page.getByText(/Add to Home Screen/).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /App Store/ })).toHaveCount(0);
  });
});
