import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';

// Every screen names itself in the browser tab and to a screen reader ("History · Huddle"), from
// the same derivation as its heading (utils/screenTitle.js; React 19 hoists <title> into <head>).
// Every page used to be just "Huddle" (1.5 test pass).

test('the sign-in screens name themselves', async ({ page }) => {
  await page.goto('/welcome');
  await expect(page).toHaveTitle('Welcome · Huddle');
  await page.goto('/login');
  await expect(page).toHaveTitle('Sign in · Huddle');
  await page.goto('/register');
  await expect(page).toHaveTitle('Create your account · Huddle');
  await page.goto('/forgot-password');
  await expect(page).toHaveTitle('Reset your password · Huddle');
});

test('each screen in the app names itself, and the title follows the tab', async ({ page, request }) => {
  await registerHousehold(page, request, 'Alex');
  await expect(page).toHaveTitle('Log · Huddle');

  await page.getByRole('link', { name: 'History' }).click();
  await expect(page).toHaveTitle('History · Huddle');

  await page.getByRole('link', { name: 'Trends' }).click();
  await expect(page).toHaveTitle('Trends · Huddle');

  await page.goto('/app/help');
  await expect(page).toHaveTitle('Huddle Handbook · Huddle');
});
