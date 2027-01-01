import { test, expect } from '@playwright/test';
import { expectedOrigins } from './site-origins';

// Coverage for the marketing landing page. The things worth asserting here are the ones that
// silently break and cost signups: a CTA that stops pointing at the app, the pricing claim
// drifting from what the product actually does, and the page overflowing on a phone.
//
// Visual/contrast checks live in e2e/tools/ rather than here -- they are development tooling,
// not a pass/fail gate on every run.

test.describe('marketing landing page', () => {
  test('renders the hero and both calls to action', async ({ page }) => {
    await page.goto('/');

    // Both halves of the promise: the shared-screen claim and the emotional one. They are the
    // page's whole positioning, so losing either in an edit should fail here. The emotional half
    // moved from a second h1 line into the lead paragraph (2026-08-23) -- the old h1 line
    // duplicated it rather than adding to it, so it was cut, not relocated as-is; assert each
    // where it actually lives now.
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toContainText("everyone's workout");
    await expect(page.locator('.hero__lead')).toContainText('people who lift in the same room');
    // Two "Start free" CTAs above the fold on desktop (nav + hero); more further down.
    await expect(page.getByRole('link', { name: 'Start free' }).first()).toBeVisible();
    await expect(page).toHaveTitle(/Huddle/);
  });

  test('every app CTA points at a real app route on the matching environment', async ({ page }) => {
    await page.goto('/');

    // Each deploy fills its own app origin into the CTAs (scripts/fill-site-origins.sh), so lower's
    // page sends people to lower's app and production's to production's.
    const { app } = expectedOrigins(page.url());

    const hrefs = await page.locator('a[href*="/login"], a[href*="/register"]').evaluateAll((els) =>
      els.map((el) => (el as HTMLAnchorElement).href)
    );

    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(new URL(href).origin).toBe(app);
      expect(href).toMatch(/\/(login|register)(\?|$)/);
    }
  });

  test('shows both plans with the 90-day line and the never-deleted promise', async ({ page }) => {
    await page.goto('/#pricing');

    const pricing = page.locator('#pricing');
    // exact:true throughout -- "Free" and "Plus" appear inside longer strings all over this
    // section, and a substring match collides with them.
    await expect(pricing.getByText('Free', { exact: true }).first()).toBeVisible();
    await expect(pricing.getByText('Plus', { exact: true }).first()).toBeVisible();
    await expect(pricing.getByText('$0', { exact: true })).toBeVisible();
    await expect(pricing.getByText('$29', { exact: true })).toBeVisible();

    // The gate itself, and the sentence that keeps it from reading as data-hostage. If either
    // disappears the pricing story is broken, so both are asserted rather than assumed.
    await expect(pricing.getByText(/90 days/).first()).toBeVisible();
    await expect(pricing.getByText(/never deleted on Free/)).toBeVisible();

    // Import SHIPPED (PR #200) and is now gated on Plus, so the "Coming soon" badge that used to
    // be asserted here is gone. What replaces it is the stronger claim: the page must contain no
    // future-tense hedging at all, because every row on it is now enforced in the product.
    await expect(pricing.getByText('Coming soon')).toHaveCount(0);

    // Export is free, and import is what Plus adds. The row by row comparison is pricing.html's, which
    // has its own tests: here there is only the way to it.
    const [free, plus] = [pricing.locator('.plan').first(), pricing.locator('.plan--featured')];
    await expect(free.getByText('Export everything to CSV, any time')).toBeVisible();
    await expect(free.getByText(/import/i)).toHaveCount(0);
    await expect(plus.getByText(/Import past workouts/)).toBeVisible();
    await expect(pricing.getByRole('link', { name: 'Compare every plan' })).toHaveAttribute('href', '/pricing.html');
  });

  test('the hero offers both ways in, Plus is on its card, and the legal pages are reachable', async ({ page }) => {
    await page.goto('/');

    // Two ways in from the hero, the web app and the App Store (2026-11-25). "Go Plus" left the
    // hero: somebody arriving cold hasn't yet seen what Plus adds, so the ask lives on its pricing
    // card, which must still carry the plan intent the app's billing screen reads.
    const hero = page.locator('.hero');
    await expect(hero.getByRole('link', { name: 'Start free' })).toBeVisible();
    await expect(hero.getByRole('link', { name: 'Download on the App Store' })).toBeVisible();
    await expect(hero.getByRole('link', { name: 'Go Plus' })).toHaveCount(0);
    await expect(page.locator('#pricing').getByRole('link', { name: 'Go Plus' })).toHaveAttribute('href', /\/register\?plan=plus$/);

    // Taking payment without these is not something to discover in production.
    const footer = page.locator('.site-footer');
    await expect(footer.getByRole('link', { name: 'Terms' })).toBeVisible();
    await expect(footer.getByRole('link', { name: 'Privacy' })).toBeVisible();
  });

  // The iPhone and iPad app: Apple's badge in the hero and the closing band, and Safari's Smart App
  // Banner, all naming one listing. check-marketing.sh checks the ids agree across every page; this
  // checks a visitor actually sees the badge, at no less than the 40px Apple requires.
  test('offers the App Store app beside the web sign-up', async ({ page }) => {
    await page.goto('/');

    const listing = /^https:\/\/apps\.apple\.com\/us\/app\/huddle-workout-tracker\/id\d+$/;
    for (const scope of ['.hero', '.cta-final']) {
      const badge = page.locator(scope).getByRole('link', { name: 'Download on the App Store' });
      await expect(badge).toBeVisible();
      await expect(badge).toHaveAttribute('href', listing);
      // Loaded, not just present: until it is, Chrome draws the alt text in its place.
      const img = badge.locator('img');
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
      const box = await img.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(40);
    }

    const banner = await page.locator('meta[name="apple-itunes-app"]').getAttribute('content');
    const id = (await page.locator('.hero .store-badge').getAttribute('href'))!.split('/id')[1];
    expect(banner).toBe(`app-id=${id}`);

    // The FAQ used to answer "No app store" -- it must point at the app now.
    const faq = page.locator('.faq__item', { hasText: 'Which devices does it run on?' });
    await expect(faq.getByRole('link', { name: 'get Huddle from the App Store' })).toHaveAttribute('href', listing);
  });

  // The merch store is a Printful Quick Store; the section is nothing but links out to it, so the
  // things that can break are a tile pointing somewhere else and a photo that never loads.
  test('the shop section shows the merch and links out to the store', async ({ page }) => {
    await page.goto('/');

    const shop = page.locator('#shop');
    await expect(shop.getByRole('heading', { level: 2, name: 'Wear the huddle' })).toBeVisible();
    await expect(shop.getByRole('link', { name: 'Shop all merch' })).toHaveAttribute('href', 'https://huddle.printful.me/');
    await expect(page.locator('.site-footer').getByRole('link', { name: 'Shop' })).toHaveAttribute('href', 'https://huddle.printful.me/');

    const tiles = shop.locator('.shop-tile');
    await expect(tiles).toHaveCount(6);
    for (const tile of await tiles.all()) {
      await expect(tile).toHaveAttribute('href', /^https:\/\/huddle\.printful\.me\/product\/[a-z0-9-]+$/);
      const img = tile.locator('img');
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    }
  });

  // Stripe receipts and the App Store listing both name this page as the support URL, and the
  // people who follow it (a charge they don't recognize, a forgotten password) are mostly signed
  // out -- which is why it lives here and not at the app's own /app/help.
  test('the support page is reachable from the footer and gives a way to reach us', async ({ page }) => {
    await page.goto('/');
    await page.locator('.site-footer').getByRole('link', { name: 'Support' }).click();
    await expect(page).toHaveURL(/\/support\.html$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Support' })).toBeVisible();
    await expect(
      page.locator('main').getByRole('link', { name: 'support@huddle.fitness' }).first()
    ).toHaveAttribute('href', 'mailto:support@huddle.fitness');
  });

  // The plain-language page for parents. Its extensionless address (/family-safety, which the App
  // Store description uses) is a Static Web Apps rewrite that the local preview server does not
  // apply, so scripts/check-marketing.sh checks that rewrite in staticwebapp.config.json instead.
  test('the family safety page is reachable from the footer', async ({ page }) => {
    await page.goto('/');
    await page.locator('.site-footer').getByRole('link', { name: 'Family safety' }).click();
    await expect(page).toHaveURL(/\/family-safety\.html$/);
    await expect(page.getByRole('heading', { level: 1, name: 'How we keep your kids safe' })).toBeVisible();
    await expect(page.locator('main').getByRole('link', { name: 'Privacy Policy' }).first()).toHaveAttribute('href', '/privacy.html');
  });

  // Apple and Google verify the developer against a website that names the seller, and the seller
  // name must match the legal entity exactly -- "Starner Consulting" without the "Co." is not it.
  // Every page, because a reviewer can land on any of them.
  for (const path of ['/', '/for-trainers.html', '/pricing.html', '/terms.html', '/privacy.html', '/support.html', '/family-safety.html', '/ai.html', '/404.html']) {
    test(`${path} names the legal entity in its footer`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('.site-footer__legal')).toHaveText(
        'Huddle is made by Starner Consulting Co.'
      );
    });

    // HUDDLE is filed with the USPTO (serial 50214775). The footer notice is where the site claims
    // the name and the logo in writing; there is deliberately no ™ beside the header wordmark, so
    // a page that loses this line claims nothing anywhere.
    test(`${path} carries the trademark notice in its footer`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('.site-footer__trademark')).toHaveText(
        /^© 20\d\d Starner Consulting Co\. Huddle™ and the Huddle logo are trademarks of Starner Consulting Co\.$/
      );
    });
  }

  test('does not scroll horizontally', async ({ page }) => {
    await page.goto('/');
    const { scrollW, clientW } = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    }));
    // 1px of slack for sub-pixel rounding at fractional device scale factors.
    expect(scrollW).toBeLessThanOrEqual(clientW + 1);
  });

  test('loads without console errors and with no broken assets', async ({ page }) => {
    const errors: string[] = [];
    const failed: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('response', (r) => {
      // Google Fonts is the one allowed third party; everything else must be same-origin and 2xx.
      if (r.status() >= 400 && !r.url().includes('fonts.g')) failed.push(`${r.status()} ${r.url()}`);
    });

    // The page's anonymous count beacon (page-view.js) goes to the API, not this site: answer it
    // here so this checks the PAGE, and a local preview with no app on :3000 isn't a console error.
    await page.route('**/public/page-views', (route) => route.fulfill({ status: 204 }));
    await page.goto('/', { waitUntil: 'networkidle' });

    expect(errors).toEqual([]);
    expect(failed).toEqual([]);
  });

  // Regression test for a real bug (2026-08-23, not theoretical): capping animation-duration to
  // 0.01ms for prefers-reduced-motion does NOT reliably land a fill-mode:both animation on its
  // `to` keyframe in Chromium -- every .reveal section rendered permanently at opacity:0, i.e.
  // the whole page below the hero was blank for anyone with that OS setting on. Fixed with an
  // explicit resting-state override; this asserts it stays fixed.
  test('every scroll-reveal section is visible under prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');

    const revealed = page.locator('.reveal');
    const count = await revealed.count();
    expect(count).toBeGreaterThan(0);

    const opacities = await revealed.evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity));
    expect(opacities).toEqual(new Array(count).fill('1'));

    // Same failure mode hit the hero's accent word (a color transition, not opacity) --
    // separately overridden, so covered separately rather than assumed to follow from the above.
    const accentColor = await page.locator('.hero__title em').evaluate((el) => getComputedStyle(el).color);
    expect(accentColor).not.toBe('rgb(28, 27, 25)'); // --color-text: never stuck on the pre-animation ink color
  });

  // The clip ships twice (H.264 MP4 for Safari and iPhones, VP9 WebM for browsers without H.264) and
  // the browser picks by each <source>'s type, so this accepts whichever one it chose.
  test('the household clip loads only once scrolled near, and never under reduced motion', async ({ page }) => {
    const video = page.locator('video.js-lazy-video');
    // `(\?|$)`: the URL carries a ?v= cache version (check-marketing.sh check 15). Anchored at `$`
    // alone this matched no request at all, so both "never fetched" checks below passed vacuously.
    const isClip = (url: string) => /app-household\.(mp4|webm)(\?|$)/.test(url);

    // Reduced motion: the clip must never be fetched -- the poster frame is the whole experience.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const clipRequests: string[] = [];
    page.on('request', (r) => isClip(r.url()) && clipRequests.push(r.url()));
    await video.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    expect(clipRequests).toEqual([]);
    await expect(video).toHaveAttribute('poster', /app-household-poster\.jpg/);

    // Normal motion: nothing fetched before the section is in view, something fetched after.
    // A fresh goto so the scroll position from the check above doesn't carry over.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    const beforeScroll: string[] = [];
    page.on('request', (r) => isClip(r.url()) && beforeScroll.push(r.url()));
    await page.waitForTimeout(300);
    expect(beforeScroll).toEqual([]);

    await video.scrollIntoViewIfNeeded();
    await expect
      .poll(async () => video.evaluate((v: HTMLVideoElement) => v.currentSrc), { timeout: 5000 })
      .toMatch(/app-household\.(mp4|webm)(\?|$)/);
  });

  // Safari plays only the MP4, and this site sends nosniff, so a clip served as
  // application/octet-stream shows Safari the poster and nothing else -- shipped that way to lower on
  // 2026-10-28. The local preview server types it right regardless, so this only bites when the suite
  // runs against a deployed site (MARKETING_BASE_URL); check-marketing.sh check 11 guards the config.
  test('the household clip is served as video, in every format', async ({ page, request }) => {
    await page.goto('/');
    const sources = await page.locator('video.js-lazy-video source').evaluateAll((els) => els.map((el) => el.getAttribute('data-src')!));
    expect(sources.length).toBeGreaterThan(1);
    for (const src of sources) {
      const res = await request.get(src, { headers: { Range: 'bytes=0-99' } });
      expect(res.status(), src).toBeLessThan(300);
      expect(res.headers()['content-type'], src).toMatch(/^video\//);
    }
  });

  // The base `img { height: auto }` rule doesn't cover <video>, so a clip's height attribute applies
  // as a literal CSS height unless something says otherwise -- barely visible on desktop, badly
  // broken in a phone-width column (2026-08-24). Assert the rendered box keeps the clip's shape at
  // both widths rather than assuming one implies the other.
  test('the household clip keeps its own aspect ratio at both a phone and a desktop width', async ({ page }) => {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const context = await page.context().browser()!.newContext({ viewport });
      const p = await context.newPage();
      await p.goto('/');
      const video = p.locator('video.js-lazy-video');
      await video.scrollIntoViewIfNeeded();
      const ratios = await video.evaluate((v: HTMLVideoElement) => ({
        rendered: v.clientWidth / v.clientHeight,
        natural: (v.videoWidth || Number(v.getAttribute('width'))) / (v.videoHeight || Number(v.getAttribute('height'))),
      }));
      expect(ratios.rendered, `at ${viewport.width}px wide`).toBeCloseTo(ratios.natural, 1);
      await context.close();
    }
  });

  // Every product screenshot is re-taken by tools/marketing-demo-shots.mjs, and each <img> declares
  // its size up front so the page doesn't jump while they load. A re-take that changes a capture's
  // shape without the markup following stretches it -- silently, and differently at every width.
  test('every product image is declared at its real shape', async ({ page }) => {
    await page.goto('/');
    const images = page.locator('main img[src*="/assets/shots/"]');
    expect(await images.count()).toBeGreaterThan(0);
    for (const img of await images.all()) {
      // Scrolled near so a lazy one loads. The hero tablet is hidden on phones; it isn't lazy, so it
      // loads without being scrolled to.
      if (await img.isVisible()) await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
      // Inside a <picture>, the file loaded may be a <source>'s (the phone-width capture on a small
      // screen), which declares its own size -- check whichever one the browser chose.
      const { src, declared, natural } = await img.evaluate((el: HTMLImageElement) => {
        const chosen = [...(el.parentElement?.querySelectorAll('source') ?? [])].find(
          (s) => s.hasAttribute('width') && el.currentSrc.endsWith(s.getAttribute('srcset')!),
        );
        const sized = chosen ?? el;
        return {
          src: el.currentSrc,
          declared: Number(sized.getAttribute('width')) / Number(sized.getAttribute('height')),
          natural: el.naturalWidth / el.naturalHeight,
        };
      });
      expect(declared, src).toBeCloseTo(natural, 2);
    }
  });

  // Nate's order and Nate's cut (2026-12-30: "have to be selective now that we have so many features").
  // The household comes first, the plate calculator well down, and what left stays off unless Nate
  // brings it back. A new section takes the place of one of these, or is a decision for Nate.
  test('tells the approved sections, in order, and nothing more', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main h2')).toHaveText([
      'What makes Huddle different', // read out, not shown
      "Everyone's in the huddle",
      'Your week, all together',
      'Log a set in two taps',
      'One clock for everyone',
      'A plan for the weeks ahead',
      'Watch it add up, week after week',
      'See what every lift works',
      'Load the bar',
      'The whole room, on your wrist',
      'Your week, on your Home Screen',
      'Free for the whole house',
      'Questions worth asking',
      'Wear the huddle',
      'Get everyone logging tonight',
    ]);
    await expect(page.locator('main table')).toHaveCount(0);
    await expect(page.locator('.faq__item')).toHaveCount(5);
  });

  // Body weight has limits: it must never read as something for kids, or as shared.
  test('says body weight is optional, private and for adults', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText(/body weight/i)).toHaveText(
      'You can track body weight too: optional, private and for adults only.',
    );
  });

  test('the two Trends cards stand exactly as tall as each other, or stack on a phone', async ({ page }) => {
    await page.goto('/');
    const cards = page.locator('.trends-pair .figure');
    await expect(cards).toHaveCount(2);
    const [first, second] = [(await cards.nth(0).boundingBox())!, (await cards.nth(1).boundingBox())!];
    if (page.viewportSize()!.width > 760) {
      expect(second.y).toBeCloseTo(first.y, 0);
      expect(Math.abs(second.height - first.height)).toBeLessThan(2);
    } else {
      expect(second.y).toBeGreaterThan(first.y + first.height);
      expect(second.width).toBeCloseTo(first.width, 0);
    }
  });

  test('the widgets follow the visitor\'s light or dark theme', async ({ page }) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('/');
      const widgets = page.locator('.widgets img');
      await expect(widgets).toHaveCount(3);
      for (const widget of await widgets.all()) {
        await widget.scrollIntoViewIfNeeded();
        const src = () => widget.evaluate((el: HTMLImageElement) => el.currentSrc);
        if (colorScheme === 'dark') await expect.poll(src).toMatch(/-dark\.png/);
        else await expect.poll(src).toMatch(/widget-(week|start|week-small)\.png/);
      }
    }
  });

  // The watch is our own drawing with a real screen laid over its glass, so the two can drift apart. And the
  // two limits have to stay in the words: it needs an iPhone, and the wrist tap needs Apple Health.
  test('the Apple Watch section keeps each screen on its glass, and says what it needs', async ({ page }) => {
    await page.goto('/');
    const section = page.locator('section', { has: page.getByRole('heading', { name: 'The whole room, on your wrist' }) });
    await expect(section).toContainText('Needs an iPhone.');
    await expect(section).toContainText('Allow Apple Health, and your wrist gets a tap when rest is up.');
    await expect(section.locator('.watch')).toHaveCount(3);
    for (const watch of await section.locator('.watch').all()) {
      const box = (await watch.locator('.watch__case').boundingBox())!;
      const screen = (await watch.locator('.watch__screen').boundingBox())!;
      // The glass in assets/watch.svg: x 17 to 393 and y 187 to 633, of 430 x 820.
      expect(screen.x).toBeGreaterThan(box.x + (box.width * 17) / 430);
      expect(screen.x + screen.width).toBeLessThan(box.x + (box.width * 393) / 430);
      expect(screen.y).toBeGreaterThan(box.y + (box.height * 187) / 820);
      expect(screen.y + screen.height).toBeLessThan(box.y + (box.height * 633) / 820);
    }
  });

  // The hero photo's one hard rule: the device (an iPad on desktop, an iPhone at 1000px and below)
  // covers the dad's face, at every screen size. The first mockup only managed it at one width: the
  // photo was cropped by the viewport's shape and the phone placed by the page's, so his whole face
  // showed beside the phone on a laptop and the phone vanished on phones. Asserted from what the
  // browser actually hit-tests on top: a grid of points over his face (in the photo's own
  // coordinates, so it follows any crop) must all land on the device, and the device must keep
  // clear of the boy's face and of the headline. Re-measure FACE and KID if hero-row.jpg changes.
  test('the hero device covers the dad\'s face, and only his, at every screen size', async ({ browser }) => {
    // In hero-row.jpg (1800 x 1200). FACE: his head, ears and beard, with margin. KID: the boy's
    // face, which must stay visible -- he is the hero.
    const FACE = { left: 0.735, right: 0.845, top: 0.21, bottom: 0.37 };
    const KID = { left: 0.48, right: 0.55, top: 0.29, bottom: 0.41 };
    const viewports = [
      [320, 568], [360, 740], [375, 667], [390, 844], [430, 932], [844, 390], [768, 1024],
      [820, 1180], [901, 700], [1000, 1000], [1001, 700], [1024, 768], [1180, 820], [1280, 720], [1366, 768],
      [1440, 900], [1920, 1080], [2560, 1440], [3440, 1440],
    ];
    for (const [width, height] of viewports) {
      const context = await browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      await page.goto('/');
      await page.locator('.hero__stage-img').evaluate((img: HTMLImageElement) => img.decode());
      // On phones the headline comes first, so on a short screen (a landscape phone) the photo
      // starts below it. Check what a visitor sees when they reach the photo.
      await page.locator('.hero__photo').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const result = await page.evaluate(({ face, kid }) => {
        const stage = document.querySelector('.hero__stage')!.getBoundingClientRect();
        const frame = document.querySelector('.hero__photo')!.getBoundingClientRect();
        const device = document.querySelector('.hero__device')!;
        const copy = document.querySelector('.hero__copy')!;
        // Points over a box in the photo's coordinates that are actually on screen: a part cropped
        // out of the frame (or below a landscape phone's fold) can't be hit-tested.
        const pointsIn = (box: typeof face) => {
          const pts: [number, number][] = [];
          for (let i = 0; i <= 6; i++) {
            for (let j = 0; j <= 6; j++) {
              const x = stage.left + stage.width * (box.left + ((box.right - box.left) * i) / 6);
              const y = stage.top + stage.height * (box.top + ((box.bottom - box.top) * j) / 6);
              if (x < frame.left || x > frame.right || y < frame.top || y > frame.bottom) continue;
              if (x < 0 || x >= window.innerWidth || y < 0 || y >= window.innerHeight) continue;
              pts.push([x, y]);
            }
          }
          return pts;
        };
        const at = ([x, y]: [number, number]) => document.elementFromPoint(x, y);
        const label = ([x, y]: [number, number]) => `(${Math.round(x)},${Math.round(y)}) hit ${at([x, y])?.className ?? 'nothing'}`;

        const dad = pointsIn(face);
        const boy = pointsIn(kid);
        // Every visible word and button of the hero copy stays on top of the device.
        const words: [number, number][] = [];
        for (const el of copy.querySelectorAll('.hero__title, .hero__lead, .hero__actions > *')) {
          const r = el.getBoundingClientRect();
          for (const fx of [0.02, 0.5, 0.98]) for (const fy of [0.1, 0.5, 0.9]) {
            const p: [number, number] = [r.left + r.width * fx, r.top + r.height * fy];
            if (p[1] >= 0 && p[1] < window.innerHeight) words.push(p);
          }
        }
        // Nor may a word run onto the photo itself, where ink on a dark gym can't be read. The photo
        // is a circle, so this compares every line of text with the circle, not with a box.
        const clip = getComputedStyle(document.querySelector('.hero__clip')!).clipPath;
        const [r, cx, cy] = clip.match(/-?[\d.]+(?=px)/g)!.map(Number);
        const overPhoto: string[] = [];
        for (const el of document.querySelectorAll('.hero__title, .hero__lead, .hero__actions > *, .hero__more, .hero__trust')) {
          const range = document.createRange();
          range.selectNodeContents(el);
          for (const line of range.getClientRects()) {
            const dx = Math.max(line.left - (frame.left + cx), 0, frame.left + cx - line.right);
            const dy = Math.max(line.top - (frame.top + cy), 0, frame.top + cy - line.bottom);
            if (Math.hypot(dx, dy) < r) overPhoto.push(el.className);
          }
        }
        return {
          overPhoto,
          dadVisible: dad.length,
          boyVisible: boy.length,
          dadUncovered: dad.filter((p) => !device.contains(at(p))).map(label),
          boyCovered: boy.filter((p) => device.contains(at(p))).map(label),
          wordsCovered: words.filter((p) => device.contains(at(p))).map(label),
        };
      }, { face: FACE, kid: KID });
      // Each is vacuous if the crop hid the face entirely: then nothing was checked.
      expect(result.dadVisible, `${width}x${height}: his face should be in the frame`).toBeGreaterThan(30);
      expect(result.boyVisible, `${width}x${height}: the boy's face should be in the frame`).toBeGreaterThan(30);
      expect.soft(result.dadUncovered, `${width}x${height}: the dad's face`).toEqual([]);
      expect.soft(result.boyCovered, `${width}x${height}: the boy's face`).toEqual([]);
      expect.soft(result.wordsCovered, `${width}x${height}: the headline and buttons`).toEqual([]);
      expect.soft(result.overPhoto, `${width}x${height}: words over the photo`).toEqual([]);
      await context.close();
    }
  });
});
