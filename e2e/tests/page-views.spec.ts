import { test, expect, type Request } from '@playwright/test';
import { registerHousehold } from './support/auth';

// The web app counts each page opened, anonymously (lib/native/pageViews.js -> POST
// /public/page-views). What is pinned here is what the privacy policy promises: the beacon names a
// route PATTERN and nothing else, carries no token or cookie, and reaches the server's real
// security chain without one (a 204, not a 401).
//
// Not a parity spec: a count is invisible to the person using the app, so there is no on-screen
// result to compare across connectivity modes. Offline the beacon is simply not delivered, which
// the unit tests pin as "never throws".
test.describe('Anonymous page counts in the web app', () => {
  test('opening a page sends its route and nothing that identifies anyone', async ({ page, request }) => {
    const beacons: Request[] = [];
    page.on('request', (req) => {
      if (req.url().endsWith('/public/page-views')) beacons.push(req);
    });

    await registerHousehold(page, request, 'Pat');
    await page.goto('/app/history');

    await expect
      .poll(() => beacons.map((b) => JSON.parse(b.postData() ?? '{}').page))
      .toContain('/app/history');

    const history = beacons.find((b) => JSON.parse(b.postData() ?? '{}').page === '/app/history')!;
    expect(JSON.parse(history.postData()!)).toEqual({ source: 'APP', page: '/app/history' });
    const headers = await history.allHeaders();
    expect(headers.authorization).toBeUndefined();
    expect(headers.cookie).toBeUndefined();
    // Accepted anonymously by the real backend.
    const response = await history.response();
    expect(response?.status()).toBe(204);
  });
});
