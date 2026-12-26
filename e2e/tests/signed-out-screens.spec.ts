import { test, expect, Page } from '@playwright/test';

// The signed-out screens' "Daylight" look (docs/architecture/design-system.md, "The signed-out screens"):
// what only a real layout can show. The form is the point of these pages, so most of this is that the
// picture beside it can never cost anyone the form.

const PAGES = ['/login', '/register', '/forgot-password'];
const phonePicture = /device-iphone.*\.jpg/;

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function open(page: Page, path: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(path);
  await expect(page.locator('.auth-card')).toBeVisible();
}

test.describe('signed-out screens', () => {
  for (const path of PAGES) {
    test(`${path} never scrolls sideways, from the narrowest phone to a big monitor`, async ({ page }) => {
      for (const [width, height] of [[320, 568], [402, 874], [834, 1112], [1024, 768], [1366, 650], [2560, 1300]]) {
        await open(page, path, width, height);
        // Below zero is the page's reserved scroll bar strip (index.css, scrollbar-gutter).
        expect(await sideways(page), `${path} at ${width}`).toBeLessThanOrEqual(0);
      }
    });
  }

  test('a phone gets the form alone and never downloads the picture', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (r) => {
      // The dev server serves the picture's address as a tiny module (?import); that isn't the picture.
      if (phonePicture.test(r.url()) && r.resourceType() === 'image') asked.push(r.url());
    });
    await open(page, '/login', 402, 874);
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.auth-scene')).toBeHidden();
    expect(asked).toEqual([]);
  });

  test('a wide window shows the phone beside the form, not over it', async ({ page }) => {
    await open(page, '/login', 1280, 800);
    const picture = page.locator('.auth-phone-screen img');
    await expect(picture).toBeVisible();
    await expect.poll(() => picture.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(800);
    const scene = (await page.locator('.auth-scene').boundingBox())!;
    const form = (await page.locator('.auth-card').boundingBox())!;
    expect(form.x).toBeGreaterThan(scene.x + scene.width);
  });

  test('the whole sign-in form fits a small laptop without scrolling', async ({ page }) => {
    await open(page, '/login', 1366, 650);
    const form = (await page.locator('.auth-card').boundingBox())!;
    expect(form.y).toBeGreaterThanOrEqual(0);
    expect(form.y + form.height).toBeLessThanOrEqual(650);
  });

  test('without the picture the form still works and no empty phone is left behind', async ({ page }) => {
    await page.route(phonePicture, (route) =>
      route.request().resourceType() === 'image' ? route.abort() : route.continue(),
    );
    await open(page, '/login', 1280, 800);
    await expect(page.locator('.auth-phone')).toHaveCount(0);
    await page.getByLabel('Email', { exact: true }).fill('nobody@example.com');
    await page.getByLabel('Password', { exact: true }).fill('not-the-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
  });
});
