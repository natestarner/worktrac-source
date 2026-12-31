import { test, expect, Page, Locator } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { pickExercise } from './support/exercises';

// What survives a scroll at the top of the screen, and what doesn't.
//
// The rule (AppShell.jsx owns it): the tab bar always sticks; the person bar sticks only for a
// household of two or more, where it is a switcher rather than a label; the Huddle lockup never
// sticks. All three used to travel together, which spent 218px portrait / 178px landscape on
// permanent chrome -- on a phone held sideways mid-set, close to half the viewport.
//
// A window under 600px wide has the phone's chrome instead: tabs at the bottom, no logo, and the person
// bar always at the top with the account button in it. Its own describe block is below.
//
// AppShell.test.jsx asserts the STRUCTURE (which bar is inside the sticky box). jsdom computes no
// layout, so only this file can tell you the structure actually produces the behaviour.

// The narrowest window with the tabs at the top, about an iPad's in split view.
test.use({ viewport: { width: 620, height: 664 } });

const logo = (page: Page) => page.locator('img[alt="Huddle"]');
const personBar = (page: Page) => page.locator('.person-pill-bar');
const tabs = (page: Page) => page.locator('.tabs-nav-bar');

// A newly-registered person's Log tab is a nearly-empty picker -- roughly half a screen, with
// nothing to scroll, which would make every assertion below pass vacuously. It used to be filled
// with search results, until search moved into a full-screen layer (#626) and stopped lengthening
// the page. Then it was the Help handbook, until that became a full page with no chrome over it. So the
// page is simply made long. It keeps settling after the first paint, so wait for it to hold still.
async function openLongTab(page: Page) {
  await page.locator('#main-content').evaluate((main) => { main.style.minHeight = '2400px'; });
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const before = document.documentElement.scrollHeight;
        await new Promise((r) => setTimeout(r, 300));
        const after = document.documentElement.scrollHeight;
        return before === after && after - window.innerHeight > 200;
      }),
    )
    .toBe(true);
}

// Re-issues the scroll on every poll rather than checking once: a page still laying out can leave a
// one-shot scrollTo short of the end.
async function scrollToBottom(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          window.scrollTo(0, document.body.scrollHeight);
          return window.scrollY;
        }),
      { message: 'page must actually scroll or these assertions prove nothing' },
    )
    .toBeGreaterThan(100);
  // sticky offsets settle on the next frame, not synchronously with scrollTo
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
}

// Playwright reports bounding boxes in viewport coordinates, so "stuck to the top" is y ~= 0 and
// "scrolled away" is a box entirely above the fold. The 2px tolerance absorbs the chrome's
// sub-pixel hairline.
async function topOf(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  expect(box, 'element has no layout box').not.toBeNull();
  return box!.y;
}

async function assertScrolledOffTop(locator: Locator, label: string) {
  const box = await locator.boundingBox();
  // A `position: static` element that has scrolled past the top still HAS a box -- it just sits
  // at a negative y. Playwright returns null only if it is not rendered at all.
  expect(box, `${label} should still be in the document, just off-screen`).not.toBeNull();
  expect(box!.y + box!.height, `${label} should have scrolled off the top`).toBeLessThanOrEqual(0);
}

async function addPerson(page: Page, name: string) {
  await page.getByRole('button', { name: '+ Add person' }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill(name);
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('.person-pill-scroll').getByRole('button', { name: new RegExp(name) })).toBeVisible();
}

test.describe('Sticky chrome by household size', () => {
  test('one person: the tab bar sticks, the logo and the person bar scroll away', async ({ page, request }) => {
    await registerHousehold(page, request, 'Alex');
    await openLongTab(page);

    await scrollToBottom(page);

    await assertScrolledOffTop(logo(page), 'the Huddle lockup');
    await assertScrolledOffTop(personBar(page), 'the person bar');
    // Nothing sticky above it, so the tab bar sits flush against the top of the viewport.
    expect(await topOf(tabs(page))).toBeLessThanOrEqual(2);
  });

  test('two people: the person bar sticks above the tab bar, and only the logo scrolls away', async ({
    page,
    request,
  }) => {
    await registerHousehold(page, request, 'Alex');
    await addPerson(page, 'Sam');
    await openLongTab(page);

    await scrollToBottom(page);

    await assertScrolledOffTop(logo(page), 'the Huddle lockup');

    // The person bar takes the top slot, and the tab bar stacks directly beneath it with no gap
    // and no overlap -- which is the whole reason the two stay in one sticky box.
    const personBox = (await personBar(page).boundingBox())!;
    expect(personBox.y).toBeLessThanOrEqual(2);
    expect(await topOf(tabs(page))).toBeCloseTo(personBox.y + personBox.height, 0);
  });

  // The account menu hangs out of the header and down across the sticky chrome. With the header
  // inside that chrome it shared its stacking context and this was free; outside it, the chrome
  // is a sibling that paints later, so at an equal z-index it covered the menu and swallowed
  // every click. Nothing asserted it directly -- it surfaced as seven unrelated specs failing on
  // "person-pill-bar ... intercepts pointer events", which is a slow way to find out.
  test('the account menu opens over the sticky chrome and stays clickable', async ({ page, request }) => {
    await registerHousehold(page, request, 'Alex');
    // Two people, so the person bar is the thing sitting directly under the menu.
    await addPerson(page, 'Sam');

    await page.locator('.account-menu').getByRole('button').click();
    const profile = page.getByRole('menuitem', { name: 'Profile' });
    await expect(profile).toBeVisible();

    // The click, not just visibility: an intercepted menu item is fully visible: it is the
    // pointer-events hit test that lands on the chrome instead.
    await profile.click({ timeout: 5000 });
    await expect(page).toHaveURL(/\/app\/profile/);
  });

  // The transition itself: the person bar has to change which box it lives in, and it must not
  // leave the household looking at a switcher that scrolls away the moment they need it.
  test('adding a second person promotes the person bar to sticky without a reload', async ({ page, request }) => {
    await registerHousehold(page, request, 'Alex');
    await openLongTab(page);
    await scrollToBottom(page);
    await assertScrolledOffTop(personBar(page), 'the person bar while solo');

    await page.evaluate(() => window.scrollTo(0, 0));
    await addPerson(page, 'Sam');
    // Adding Sam switches to Sam, on Sam's own last tab (Log for a new person) -- a beat later.
    // Wait for that, or the long tab is "already open" when checked and gone a moment after.
    await expect(page).toHaveURL(/\/app\/log/);
    await openLongTab(page);

    await scrollToBottom(page);

    expect(await topOf(personBar(page))).toBeLessThanOrEqual(2);
  });
});

// A phone. The rule is the window's width (usePhoneLayout.js and index.css's "Phone chrome").
test.describe('Phone chrome', () => {
  test.use({ viewport: { width: 390, height: 664 } });

  test('one person: the person bar stays at the top and the tabs at the bottom, with no logo', async ({ page, request }) => {
    await registerHousehold(page, request, 'Alex');
    await expect(logo(page)).toHaveCount(0);
    await openLongTab(page);
    await scrollToBottom(page);

    expect(await topOf(personBar(page))).toBeLessThanOrEqual(2);
    const tabBox = (await tabs(page).boundingBox())!;
    expect(tabBox.y + tabBox.height).toBeCloseTo(664, 0);
  });

  test('the end of a page clears the tabs', async ({ page, request }) => {
    await registerHousehold(page, request, 'Alex');
    await openLongTab(page);
    await scrollToBottom(page);

    const end = await page.locator('.tab-panel').evaluate((el) => el.getBoundingClientRect().bottom);
    expect(end).toBeLessThanOrEqual(await topOf(tabs(page)));
  });

  test('the tabs go while a field is being typed in, and nothing moves', async ({ page, request }) => {
    await registerHousehold(page, request, 'Alex');
    await pickExercise(page, 'Barbell Bench Press');
    const field = page.locator('#main-content input').first();
    await expect(field).toBeVisible();
    const before = (await field.boundingBox())!.y;

    await field.focus();
    await expect(tabs(page)).toBeHidden();
    expect((await field.boundingBox())!.y).toBeCloseTo(before, 0);

    await field.blur();
    await expect(tabs(page)).toBeVisible();
  });

  test('the account menu carries Go Plus and Add a person, and opens over the page', async ({ page, request }) => {
    await registerHousehold(page, request, 'Alex');
    await page.locator('.account-menu').getByRole('button').click();
    await expect(page.getByRole('menuitem', { name: 'Go Plus' })).toBeVisible();

    await page.getByRole('menuitem', { name: 'Add a person' }).click({ timeout: 5000 });
    await expect(page.getByRole('dialog').getByPlaceholder('Name', { exact: true })).toBeVisible();
  });

  // Dragging an iPad's split view changes the layout under an open page.
  test('widening the window past 600px brings the wide chrome back', async ({ page, request }) => {
    await registerHousehold(page, request, 'Alex');
    await expect(logo(page)).toHaveCount(0);

    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(logo(page)).toBeVisible();
    expect(await topOf(tabs(page))).toBeLessThan(200);
    await expect(page.locator('.account-menu')).toHaveCount(1);
  });
});

// The tab bar's own describe block, separate from this file's one width: these tests sweep a RANGE,
// from a narrow phone up through desktop.
test.describe('Tab bar: every tab fits at every width', () => {
  // Only a real browser can prove any of this: jsdom lays nothing out.

  // Two old bugs: the row was wider than a phone, so the last tab needed a swipe nothing suggested; and
  // the first fix stretched it to the full width everywhere, wrong on a tablet or desktop, where it hugs
  // its own content.
  for (const width of [320, 375, 414, 599, 600, 768, 1280]) {
    test(`fits without scrolling at ${width}px`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 700 });
      await registerHousehold(page, request, 'Alex');

      // No scrolling needed to reach any of them (bug #1) -- a structural guarantee now
      // (`max-width: 100%` on `.seg`), not just a measurement that happened to hold on the fonts
      // this could be tested against. Deliberately NOT also asserting each tab's own label never
      // overflows its box: under a wider-than-measured font that IS how the guarantee holds --
      // ellipsis, not the overlap `.seg-fill`'s own item rule guards against -- so some per-label
      // overflow here is the safety net working, not a regression.
      const navOverflow = await page
        .locator('.tabs-nav-bar')
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(navOverflow, `the tab bar needs ${navOverflow}px of horizontal scroll to reach every tab`).toBeLessThanOrEqual(1);

      // And it never grows wider than its own container (bug #2), checked at the widest end of
      // the sweep where "shrink to fit" and "stretch to fill" look identical at narrow widths but
      // diverge sharply once there's room to spare.
      if (width >= 768) {
        const barWidth = (await page.locator('.tabs-nav-bar').boundingBox())!.width;
        const segWidth = (await page.locator('.tabs-nav-bar .seg').boundingBox())!.width;
        expect(segWidth, 'the tab bar stretched to fill its full-width container instead of hugging its own content').toBeLessThan(barWidth * 0.6);
      }
    });
  }

  // The app never renders outside Apple's own fonts with the font it was measured in, so force one much
  // wider and check the guarantee holds: a label may shorten, the row may not overflow.
  for (const width of [375, 600]) test(`still fits under a much wider font at ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 700 });
    await registerHousehold(page, request, 'Alex');

    await page.addStyleTag({
      content: '.tabs-nav-bar .seg-item { font-family: "Times New Roman", serif !important; letter-spacing: 1.5px !important; }',
    });

    const navOverflow = await page
      .locator('.tabs-nav-bar')
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(navOverflow, `the tab bar needs ${navOverflow}px of horizontal scroll under a wider font`).toBeLessThanOrEqual(1);
  });
});

// Nate, 2026-12-30: with the names over it, Profile read as the picked person's. The pages about the login are full
// pages, like the routine builder's, so their own bar has to stay: it is the only way out.
test.describe('an account page', () => {
  for (const [size, viewport] of [['a phone', { width: 390, height: 664 }], ['a tablet', { width: 834, height: 900 }]] as const) {
    test(`has no names and no tabs, and keeps Back in reach, on ${size}`, async ({ page, request }) => {
      await page.setViewportSize(viewport);
      await registerHousehold(page, request, 'Alex');
      await page.getByRole('link', { name: 'Routines', exact: true }).click();
      for (const name of ['Profile', 'App settings', 'Help', 'Contact us']) {
        await page.locator('.account-menu').getByRole('button').click();
        await page.getByRole('menuitem', { name }).click();
        const back = page.getByRole('button', { name: '← Back' });
        await expect(back).toBeVisible();
        await expect(personBar(page)).toBeHidden();
        await expect(tabs(page)).toBeHidden();
        if (name === 'Help') {
          await scrollToBottom(page);
          expect(await topOf(page.locator('.page-topbar'))).toBeCloseTo(0, 0);
        }
        await back.click();
        await expect(page).toHaveURL(/\/app\/routines/);
        await expect(personBar(page)).toBeVisible();
      }
    });
  }
});
