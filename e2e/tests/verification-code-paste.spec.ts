import { test, expect } from '@playwright/test';
import { fetchPendingCode } from './support/auth';

// The emailed code is drawn as two groups ("123 456", verification-code.html), so a code copied out
// of an email can carry the gap -- or the sentence around it. The field had maxLength={6}, which the
// browser applies to a paste BEFORE the app strips non-digits: "123 456" landed as "12345", and
// "Your code is 123456" as nothing at all. Reported from TestFlight 1.4 (2026-11-25), where pasting
// the code was already awkward. insertText is what a paste delivers, maxLength and all.
test.describe('pasting the emailed code', () => {
  test('a code pasted with its gap confirms the account', async ({ page, request }) => {
    const email = `huddle+e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@starner.co`;
    await page.goto('/register');
    await page.getByPlaceholder('e.g. Alex').fill('Jordan');
    await page.getByPlaceholder('you@example.com').fill(email);
    await page.getByPlaceholder('At least 8 characters').fill('password123');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/confirm-email/);

    const { apiUrl } = await (await request.get('/config.json')).json();
    const code = await fetchPendingCode(request, apiUrl, email);

    const field = page.getByLabel('Verification code', { exact: true });
    await field.focus();
    await page.keyboard.insertText(`${code.slice(0, 3)} ${code.slice(3)}`);
    await expect(field).toHaveValue(code);

    // The pasted code is six digits, so it submits by itself (ConfirmEmailPage).
    await expect(page).toHaveURL(/\/app\/log/);
  });

  test('a code pasted inside its sentence keeps just the code', async ({ page }) => {
    await page.goto('/forgot-password');
    await page.getByPlaceholder('you@example.com').fill(`huddle+e2e-nobody-${Date.now()}@starner.co`);
    await page.getByRole('button', { name: 'Send reset code' }).click();
    const field = page.getByLabel('Reset code', { exact: true });
    await field.focus();
    await page.keyboard.insertText('Your code is 482 913');
    await expect(field).toHaveValue('482913');
  });

  // A real copy and paste, over a code already in the box: the new one replaces it. Chromium only: it
  // is the engine Playwright can grant clipboard access to.
  test('an ordinary paste replaces the code that was there', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'clipboard permissions are Chromium-only in Playwright');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/forgot-password');
    await page.getByPlaceholder('you@example.com').fill(`huddle+e2e-nobody-${Date.now()}@starner.co`);
    await page.getByRole('button', { name: 'Send reset code' }).click();
    const field = page.getByLabel('Reset code', { exact: true });
    await field.fill('111111');

    await page.evaluate(() => navigator.clipboard.writeText('Your code is 482 913. It expires in 15 minutes.'));
    await field.press('ControlOrMeta+v');
    await expect(field).toHaveValue('482913');
  });

  // TestFlight 1.4 build 34: "something happens in the background whenever I click into the box".
  // The code screens centred their card vertically, and in the app the window shrinks above the
  // keyboard, so the card re-centred -- jumped up -- under the finger as the keyboard arrived. On a
  // phone the card now sits at the top, where the keyboard has nothing to move. Tap at full phone
  // height, then shrink the window as the keyboard does.
  test('the code screen does not move when the keyboard opens', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/forgot-password');
    await page.getByPlaceholder('you@example.com').fill(`huddle+e2e-nobody-${Date.now()}@starner.co`);
    await page.getByRole('button', { name: 'Send reset code' }).click();
    const field = page.getByLabel('Reset code', { exact: true });
    await expect(field).toBeVisible();

    const before = await field.boundingBox();
    await field.click();
    await page.setViewportSize({ width: 390, height: 420 });
    await expect
      .poll(async () => Math.round(((await field.boundingBox())?.y ?? 0) - (before?.y ?? 0)))
      .toBe(0);
  });

  // Nate on a real iPhone, 2026-12-30: sign-up jittered with the keyboard up, and its code box offered no Paste. A
  // script had followed Safari's visible part and scrolled the page for it. Now nothing does: every field stands over
  // the keyboard as the page is, and none of them moves when it is entered or when the keyboard comes. Safari shows
  // the keyboard only through visualViewport, which is faked here; the shortest one in use is about 385px.
  test('signing up, nothing moves when a field is entered or the keyboard opens', async ({ page }) => {
    await page.addInitScript(() => {
      const vv = new EventTarget() as EventTarget & Record<string, number>;
      Object.assign(vv, { offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1, width: 390, height: 844 });
      Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    const places = (selector: string) =>
      page.evaluate((all) => [window.scrollY, ...[...document.querySelectorAll(all)].map((el) => {
        const { top, bottom } = el.getBoundingClientRect();
        return `${Math.round(top)}-${Math.round(bottom)}`;
      })], selector);
    // The keyboard comes, and Safari slides its view a little on the way, as it does.
    const keyboard = async (up: boolean) => {
      for (const [height, offsetTop] of up ? [[600, 20], [385, 24], [385, 0]] : [[844, 0]]) {
        await page.evaluate(([h, top]) => {
          Object.assign(window.visualViewport as object, { height: h, offsetTop: top });
          window.visualViewport!.dispatchEvent(new Event('resize'));
          window.visualViewport!.dispatchEvent(new Event('scroll'));
        }, [height, offsetTop]);
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      }
    };

    await page.goto('/register');
    const signUp = '[data-you-pill], h1, .auth-sheet input, .you-colors';
    await expect(page.getByLabel('Your name')).toBeVisible();
    const before = await places(signUp);
    for (const field of ['Your name', 'Email', 'Password']) {
      await page.getByLabel(field, { exact: true }).click();
      await keyboard(true);
      expect(await places(signUp), field).toEqual(before);
    }
    const password = await page.getByLabel('Password', { exact: true }).boundingBox();
    expect(password!.y + password!.height, 'the last field is over the keyboard').toBeLessThanOrEqual(380);
    await keyboard(false);

    await page.getByLabel('Your name').fill('Alex');
    await page.getByLabel('Email', { exact: true }).fill(`huddle+e2e-nobody-${Date.now()}@starner.co`);
    await page.getByLabel('Password', { exact: true }).fill('a-long-password');
    await page.getByRole('button', { name: 'Create account' }).click();
    const code = page.getByLabel('Verification code');
    await expect(code).toBeVisible();
    await expect(page.locator('.you-turn')).toHaveCount(0);
    const codePage = '[data-you-pill], h1, .auth-sheet input, .auth-sheet button';
    const still = await places(codePage);
    // Back from Mail: the box is left, and tapped again with the keyboard coming up.
    await code.blur();
    await code.click();
    await keyboard(true);
    expect(await places(codePage)).toEqual(still);
  });

  // Nate, 2026-12-30: "if the email code page isn't scrolled to the top after the registration form submits, it should
  // automatically glide to the top". It glides while the account is asked for, so the change itself happens on a page
  // that stands still.
  test('submitting from down the page glides to the top, and the code page starts there', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 400 });
    await page.goto('/register');
    await page.getByLabel('Your name').fill('Alex');
    await page.getByLabel('Email', { exact: true }).fill(`huddle+e2e-nobody-${Date.now()}@starner.co`);
    await page.getByLabel('Password', { exact: true }).fill('a-long-password');
    await page.evaluate(() => window.scrollTo(0, 240));
    await page.evaluate(() => {
      const seen: { path: string; y: number }[] = [];
      Object.assign(window, { seen });
      const look = () => {
        seen.push({ path: window.location.pathname, y: Math.round(window.scrollY) });
        requestAnimationFrame(look);
      };
      look();
    });
    await page.getByLabel('Password', { exact: true }).press('Enter');
    await expect(page.getByLabel('Verification code')).toBeVisible();
    await expect(page.locator('.you-turn')).toHaveCount(0);
    const seen = await page.evaluate(() => (window as unknown as { seen: { path: string; y: number }[] }).seen);
    const between = seen.filter(({ path, y }) => path === '/register' && y > 0 && y < 240);
    expect(between.length, 'a glide, not a jump').toBeGreaterThan(3);
    expect(seen.filter(({ path }) => path === '/confirm-email').every(({ y }) => y === 0), 'the code page never moves').toBe(true);
  });
});
