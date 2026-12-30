import type { Page } from '@playwright/test';

/**
 * Out of Profile, App settings, Plan & billing, Help or Contact us, by Back, the way a person leaves: these are full
 * pages with no names, no tabs and no account menu (Nate, 2026-12-30). Nothing happens anywhere else. A setting's own
 * page is two steps, and Back is a client-side step, so it works offline.
 */
export async function leaveAccountPages(page: Page): Promise<void> {
  while (/^\/app\/(profile|settings|billing|help|contact)(\/|$)/.test(new URL(page.url()).pathname)) {
    const from = page.url();
    await page.locator('.page-topbar').getByRole('button', { name: '← Back' }).click();
    await page.waitForURL((url) => url.href !== from);
  }
}
