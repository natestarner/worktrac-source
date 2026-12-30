import { expect, test } from '@playwright/test';
import { registerHousehold, setBillingPlan } from './support/auth';
import { forEachConnectivityMode } from './support/parity';
import { leaveAccountPages } from './support/accountPages';

// What only Plus has, shown where it would be (docs/architecture/billing-reference.md, "Plus shown in place"). The walk
// that needs a real browser: its history on the way back, and the page Stripe loads after a payment.
test.describe('Unlock with Plus', () => {
  test('adding a person: the name survives a look at the plan, and the upgrade', async ({ page, request }) => {
    const email = await registerHousehold(page, request, 'Nate');
    const sheet = page.getByRole('dialog', { name: 'Add a person' });
    const name = sheet.getByPlaceholder('Name', { exact: true });
    const lock = sheet.getByRole('link', { name: 'Email Unlock with Plus' });

    await page.getByRole('button', { name: '+ Add person' }).click();
    await name.fill('Riley');
    await lock.click();

    await expect(page).toHaveURL(/\/app\/billing$/);
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('listitem').filter({ hasText: 'A personal login for anyone' })).toBeInViewport();
    await page.getByRole('button', { name: '← Back' }).click();
    await expect(name).toHaveValue('Riley');

    // Closed is closed: a reload doesn't bring it back.
    await sheet.getByRole('button', { name: 'Cancel' }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: '+ Add person' })).toBeVisible();
    await expect(sheet).toBeHidden();

    // Paying on the web: Stripe takes the page over and loads it again from its own address.
    await page.route('**/api/billing/checkout-session', (route) =>
      route.fulfill({ json: { clientSecret: 'cs_test_secret', publishableKey: 'pk_test_1' } }),
    );
    await page.route('**/js.stripe.com/**', (route) => route.abort());
    await page.route('**/api/billing/checkout-session/*/reconcile', async (route) => {
      await setBillingPlan(request, email, 'PLUS');
      await route.fulfill({ json: { plan: 'PLUS', status: 'ACTIVE' } });
    });
    await page.getByRole('button', { name: '+ Add person' }).click();
    await name.fill('Riley');
    await lock.click();
    const started = page.waitForResponse('**/api/billing/checkout-session');
    await page.getByRole('button', { name: 'Upgrade to Plus' }).click();
    await started;
    await page.goto('/app/billing?checkout=cs_test_fake_session_id');
    await page.getByRole('dialog', { name: 'Welcome to Huddle Plus' }).getByRole('button', { name: 'Done' }).click();

    await expect(name).toHaveValue('Riley');
    await expect(sheet.getByPlaceholder('Email (optional)')).toBeFocused();
    await expect(lock).toHaveCount(0);
  });
});

// The plan is on the device with the sign-in, and a tap on a lock only opens a screen: the same with no signal.
forEachConnectivityMode('a lock is there, and leads to the plan with its feature first', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Nate');
  },
  navigate: async (page) => {
    await leaveAccountPages(page);
    await page.locator('.account-menu').getByRole('button').click();
    await page.getByRole('menuitem', { name: 'App settings' }).click();
    await page.getByRole('link', { name: 'Data', exact: true }).click();
  },
  act: async (page) => {
    await page.getByRole('link', { name: 'Import data Unlock with Plus' }).click();
  },
  assert: async (page) => {
    await expect(page).toHaveURL(/\/app\/billing$/);
    await expect(page.getByRole('listitem').first()).toContainText('Import past workouts');
  },
});
