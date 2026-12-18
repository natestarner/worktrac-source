import { randomUUID } from 'node:crypto';
import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { fetchPendingCode, loginAs, setBillingPlan } from './support/auth';

// The positive admin path logs in as the local ADMIN_EMAILS address. That address is a real
// mailbox on a deployed environment, and this file must not register or guess its password
// there. globalTeardown.ts draws the same line. On a local stack the address is created with
// the shared local password the first time it is needed.

const ADMIN_EMAIL = 'nate+huddleadmin@starner.co';
const ADMIN_PASSWORD = 'password123';

function isLocal(baseURL: string | undefined): boolean {
  if (!baseURL) return false;
  try {
    const host = new URL(baseURL).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch {
    return false;
  }
}

test('an admin filter and sort stay after a reload', async ({ page, request, baseURL }) => {
  test.skip(!isLocal(baseURL), 'registers the local admin account; skipped against a deployed environment');

  const configResponse = await request.get('/config.json');
  const { apiUrl } = (await configResponse.json()) as { apiUrl: string };
  const api = apiUrl || '';
  await ensureLocalAdmin(request, api);

  const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
  const alphaName = `Aaa Filter ${suffix}`;
  const zuluName = `Zzz Filter ${suffix}`;
  await registerHousehold(request, api, alphaName);
  await registerHousehold(request, api, zuluName);

  await loginAs(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await page.goto('/admin/accounts');

  const filter = page.getByRole('searchbox', { name: 'Filter Households' });
  await filter.fill(zuluName);
  await expect(page.getByText(zuluName).first()).toBeVisible();
  await expect(page.getByText(alphaName)).toHaveCount(0);

  // Both of this test's households and nothing else: the table draws its first page of rows, and in a
  // full suite's database the other households can push "Zzz" onto a later one.
  await filter.fill(`Filter ${suffix}`);
  await page.getByRole('button', { name: 'Sort by Household' }).click();
  await expect.poll(() => rowOrder(page, alphaName, zuluName)).toBe('alpha-first');

  await page.reload();
  await expect(page.locator('th[aria-sort="ascending"]')).toContainText('Household');
  await expect.poll(() => rowOrder(page, alphaName, zuluName)).toBe('alpha-first');

  await filter.fill(alphaName);
  await page.reload();
  await expect(filter).toHaveValue(alphaName);
  await expect(page.getByText(alphaName).first()).toBeVisible();
  await expect(page.getByText(zuluName)).toHaveCount(0);
  await expect(page.locator('th[aria-sort="ascending"]')).toContainText('Household');
});

test('a Pro plan shows how full its band is, and overview names who needs a look', async ({ page, request, baseURL }) => {
  test.skip(!isLocal(baseURL), 'registers the local admin account; skipped against a deployed environment');

  const configResponse = await request.get('/config.json');
  const { apiUrl } = (await configResponse.json()) as { apiUrl: string };
  const api = apiUrl || '';
  await ensureLocalAdmin(request, api);

  const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
  const practiceName = `Practice Band ${suffix}`;
  const practiceEmail = await registerHousehold(request, api, practiceName);
  await setBillingPlan(request, practiceEmail, 'PRO', 40);

  const storeName = `Store Bill ${suffix}`;
  const storeEmail = await registerHousehold(request, api, storeName);
  await setBillingPlan(request, storeEmail, 'PLUS', undefined, 'APP_STORE');

  await loginAs(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await page.goto('/admin/accounts');

  const filter = page.getByRole('searchbox', { name: 'Filter Households' });
  await filter.fill(practiceName);
  const practiceRow = page.locator('table[aria-label="Households"] tbody tr', { hasText: practiceName });
  await expect(practiceRow).toContainText('Practice · 0 of 40');

  await filter.fill(storeName);
  const storeRow = page.locator('table[aria-label="Households"] tbody tr', { hasText: storeName });
  await expect(storeRow).toContainText('App Store (sandbox)');
  await expect(storeRow).toContainText(/e2e-\d+/);

  await page.goto('/admin');
  const look = page.getByRole('region', { name: 'Needs a look' });
  await expect(look.getByText('Past due')).toBeVisible();
  await expect(look.getByText('Set to cancel')).toBeVisible();
  await expect(look.getByText('Comped')).toBeVisible();
});

async function rowOrder(page: Page, alphaName: string, zuluName: string) {
  const texts = await page.locator('table[aria-label="Households"] tbody tr').allTextContents();
  const alphaAt = texts.findIndex((text) => text.includes(alphaName));
  const zuluAt = texts.findIndex((text) => text.includes(zuluName));
  if (alphaAt < 0 || zuluAt < 0) return 'missing';
  return alphaAt < zuluAt ? 'alpha-first' : 'zulu-first';
}

async function ensureLocalAdmin(request: APIRequestContext, apiUrl: string) {
  const login = await request.post(`${apiUrl}/api/auth/login`, {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  if (login.ok()) return;

  const registered = await request.post(`${apiUrl}/api/auth/register`, {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, personName: 'Admin', accountName: 'Admin' },
  });
  expect(registered.ok(), `local admin login failed and register returned ${registered.status()}`).toBeTruthy();
  const code = await fetchPendingCode(request, apiUrl, ADMIN_EMAIL);
  const confirm = await request.post(`${apiUrl}/api/auth/confirm-email`, {
    data: { email: ADMIN_EMAIL, code },
  });
  expect(confirm.ok()).toBeTruthy();
}

async function registerHousehold(request: APIRequestContext, apiUrl: string, accountName: string) {
  const email = `huddle+e2e-${Date.now()}-${randomUUID().replace(/-/g, '').slice(0, 12)}@starner.co`;
  const registered = await request.post(`${apiUrl}/api/auth/register`, {
    data: { email, password: ADMIN_PASSWORD, personName: accountName, accountName },
  });
  expect(registered.ok(), await registered.text()).toBeTruthy();
  const code = await fetchPendingCode(request, apiUrl, email);
  const confirm = await request.post(`${apiUrl}/api/auth/confirm-email`, {
    data: { email, code },
  });
  expect(confirm.ok(), await confirm.text()).toBeTruthy();
  return email;
}
