import { test, expect, type Request } from '@playwright/test';
import { expectedOrigins } from './site-origins';

// Every page sends one anonymous count to its own environment's API (marketing/page-view.js):
// app.<domain> -> api.<domain>, or the app's own origin for a local preview. The beacon is answered
// here rather than reaching the API, so running this against a deployed site adds nothing to its
// counts.

const PAGES: Array<[string, string]> = [
  ['/', '/'],
  ['/pricing.html', '/pricing.html'],
  ['/for-trainers.html', '/for-trainers.html'],
  ['/family-safety.html', '/family-safety.html'],
  ['/privacy.html', '/privacy.html'],
  // The 404 page answers whatever URL was asked for (a deploy serves it for every unknown URL; the
  // local preview only at its own name), so it names itself.
  ['/404.html', '/not-found'],
];

function apiOrigin(app: string) {
  const url = new URL(app);
  return url.hostname.startsWith('app.')
    ? `${url.protocol}//api.${url.hostname.slice(4)}`
    : url.origin;
}

test.describe('anonymous page counts', () => {
  for (const [path, page] of PAGES) {
    test(`${path} counts itself, and sends nothing about the visitor`, async ({ page: tab, baseURL }) => {
      const { app } = expectedOrigins(baseURL!);
      const beacons: Request[] = [];
      await tab.route('**/public/page-views', async (route) => {
        beacons.push(route.request());
        await route.fulfill({ status: 204 });
      });

      await tab.goto(path);
      await expect.poll(() => beacons.length).toBe(1);

      const beacon = beacons[0];
      expect(beacon.method()).toBe('POST');
      expect(beacon.url()).toBe(`${apiOrigin(app)}/public/page-views`);
      expect(JSON.parse(beacon.postData() ?? '{}')).toEqual({ source: 'MARKETING', page, referrer: '' });
      // No cookie and no credentials ride along: nothing here can identify who opened the page.
      const headers = await beacon.allHeaders();
      expect(headers.cookie).toBeUndefined();
      expect(headers.authorization).toBeUndefined();
    });
  }

  test('a visit from another site names that site, and one from our own pages does not', async ({ page: tab }) => {
    const bodies: string[] = [];
    await tab.route('**/public/page-views', async (route) => {
      bodies.push(route.request().postData() ?? '');
      await route.fulfill({ status: 204 });
    });

    await tab.goto('/pricing.html', { referer: 'https://www.example.org/best-workout-apps' });
    await expect.poll(() => bodies.length).toBe(1);
    expect(JSON.parse(bodies[0]).referrer).toBe('https://www.example.org');

    // Then onward from our own page: a move around the site is not a referral.
    await tab.goto('/for-trainers.html', { referer: tab.url() });
    await expect.poll(() => bodies.length).toBe(2);
    expect(JSON.parse(bodies[1]).referrer).toBe('');
  });
});
