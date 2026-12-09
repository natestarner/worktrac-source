import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, logSetButton, tapLogSet } from './support/exercises';

// A brand-new person's Log tab offers five pictured exercises under "Or start with". Opening one
// is just looking: the list stays until a set is actually logged, which is what moves that
// exercise onto Previously Logged and retires the starter block.
test('opening a starter exercise does not add it, and logging one replaces the list', async ({ page, request }) => {
  await registerHousehold(page, request, 'Sam');

  const pushUp = page.getByRole('button', { name: 'Push-up', exact: true });
  await expect(page.getByText('Or start with')).toBeVisible();
  await expect(pushUp.locator('img')).toHaveAttribute('src', /push-up\.webp$/);

  await pushUp.click();
  await expect(logSetButton(page)).toBeVisible();
  await page.getByRole('button', { name: '← Log' }).click();

  await expect(page.getByText('Or start with')).toBeVisible();
  await expect(page.locator('.picker-chip')).toHaveCount(0);

  await page.getByRole('button', { name: 'Push-up', exact: true }).click();
  await tapLogSet(page);
  await dismissPrCelebration(page);
  await page.getByRole('button', { name: '← Log' }).click();

  await expect(page.getByText('Or start with')).toHaveCount(0);
  await expect(page.getByText('Previously Logged')).toBeVisible();
  await expect(page.locator('.picker-chip', { hasText: 'Push-up' })).toBeVisible();
});
