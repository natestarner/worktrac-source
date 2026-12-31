import { test, expect, Page } from '@playwright/test';
import { registerHousehold } from './support/auth';

// The signed-out screens' "Daylight" look (docs/architecture/design-system.md, "The signed-out screens"):
// what only a real layout can show. The form is the point of these pages, so most of this is that the
// picture beside it can never cost anyone the form.

const PAGES = ['/welcome', '/login', '/register', '/forgot-password'];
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

  // The first screen (Nate, 2026-12-27) is for a device nobody has signed in on, opened on its own.
  test('a new device is welcomed, email is one tap away, and Sign in is one tap away', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/welcome$/);
    await page.getByRole('button', { name: 'Continue with email' }).click();
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Your name' })).toBeVisible();
    await expect(page.getByLabel(/Household name|Account name/)).toHaveCount(0);

    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('link', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  });

  test('a device somebody has signed in on goes straight to Sign in', async ({ page, request }) => {
    await registerHousehold(page, request, 'Ines', { throughScreens: true });
    await page.evaluate(() => localStorage.removeItem('workout-tracker-token'));
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('a link opened on a new device goes to Sign in, not the welcome', async ({ page }) => {
    await page.goto('/app/follow/abc');
    await expect(page).toHaveURL(/\/login$/);
  });

  // At 320x568 and on a phone held sideways, every way in is on the screen without scrolling.
  test('the welcome fits the smallest phone, and a phone on its side', async ({ page }) => {
    for (const [width, height] of [[320, 568], [852, 393]]) {
      await open(page, '/welcome', width, height);
      const foot = (await page.getByRole('link', { name: 'Sign in' }).boundingBox())!;
      expect(foot.y + foot.height, `${width}x${height}`).toBeLessThanOrEqual(height);
    }
  });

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

  // Nate, 2026-12-30: "The login page scrolls up and down, and I'm not sure if it needs to". 402x653 is what Brave leaves
  // of an iPhone's screen with its bars showing; Apple's and Google's buttons are 44px each on the web.
  test('sign-in fits an iPhone without scrolling, with Apple and Google on it', async ({ page }) => {
    await page.addInitScript(() => Object.assign(window, { __huddleTestIdentityProvider: async () => ({}) }));
    for (const [width, height] of [[402, 653], [390, 664], [402, 714]]) {
      await open(page, '/login', width, height);
      const providers = page.locator('.provider-button-slot');
      await expect(providers).not.toHaveCount(0);
      await providers.evaluateAll((slots: HTMLElement[]) => {
        // Apple's and Google's: a local server has neither, only the tests' own, and lower has all three.
        if (slots.length === 1) slots[0].after(slots[0].cloneNode(true));
        slots.slice(2).forEach((slot) => { slot.style.display = 'none'; });
        document.querySelectorAll<HTMLElement>('.provider-button-slot button').forEach((b) => { b.style.cssText += 'min-height:44px;height:44px'; });
        // Only a dev build has this line.
        [...document.querySelectorAll('a')].find((a) => a.textContent === 'Developer sign-in')?.parentElement?.remove();
      });
      expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), `${width}x${height}`).toBeLessThanOrEqual(0);
    }
  });

  // "if someone clicks sign up when they are scrolled down, it takes them to the registration page also scrolled down
  // when ideally it would be at the top" (Nate, the same day).
  test('every signed-out page opens at its top, however far down the last one was', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 360 });
    await page.goto('/login');
    const follow = async (link: string, to: RegExp) => {
      await page.getByRole('link', { name: link, exact: true }).scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(40);
      await page.getByRole('link', { name: link, exact: true }).evaluate((a) => (a as HTMLAnchorElement).click());
      await expect(page).toHaveURL(to);
      expect(await page.evaluate(() => window.scrollY), link).toBe(0);
    };
    await follow('Sign up', /\/register$/);
    await follow('Sign in', /\/login$/);
    await follow('Forgot password?', /\/forgot-password$/);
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
