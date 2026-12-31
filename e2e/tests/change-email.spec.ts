import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { addMemberLogin, fetchPendingCode, loginAs, registerHousehold } from './support/auth';
import { addPerson } from './support/people';
import { dismissPrCelebration, pickExercise, tapLogSet } from './support/exercises';
import { goHardOffline, goOnline, outboxCountText, waitForOutboxDrain } from './support/offline';
import { leaveAccountPages } from './support/accountPages';

/**
 * Changing the email a login signs in with (Profile → Email → Change), and the "This wasn't me"
 * link the OLD address is sent. EmailChangeTest covers the server's rules; this covers the real
 * screens: the code step, the replacement session, other devices being signed out, and the secure
 * page.
 *
 * The code comes from TestCodeCache like every other e2e code. The secure link's raw token exists
 * only in the email, so the key-gated test route plants a known one, the same trick the invite
 * specs use.
 */

// ⚠️ The `huddle+e2e-` prefix is what TestDataCleanupService and the e2e no-op mail pattern match,
// so a changed-to address must keep it, or the household outlives the run and mail goes out.
function newE2eAddress() {
  return `huddle+e2e-moved-${Date.now()}-${randomUUID().slice(0, 8)}@starner.co`;
}

async function apiUrlOf(request: APIRequestContext): Promise<string> {
  const { apiUrl } = await (await request.get('/config.json')).json();
  return apiUrl;
}

async function openProfile(page: Page) {
  await leaveAccountPages(page);
  await page.locator('.account-menu').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Profile' }).click();
}

async function changeEmail(page: Page, request: APIRequestContext, newEmail: string, password = 'password123') {
  await openProfile(page);
  await page.getByRole('button', { name: 'Change email' }).click();
  const dialog = page.getByRole('dialog', { name: 'Change your email' });
  await dialog.getByLabel('New email').fill(newEmail);
  await dialog.getByLabel('Current password').fill(password);
  await dialog.getByRole('button', { name: 'Send code' }).click();

  // Nothing has changed yet: the code step names the new address and waits.
  await expect(dialog.getByLabel('Code', { exact: true })).toBeVisible();
  const code = await fetchPendingCode(request, await apiUrlOf(request), newEmail);
  await dialog.getByLabel('Code', { exact: true }).fill(code);
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function expectSignInRefused(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
}

async function logout(page: Page) {
  await waitForOutboxDrain(page);
  await leaveAccountPages(page);
  await page.locator('.account-menu').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
}

test.describe('Changing your email', () => {
  test('the new address signs in, this device stays signed in, and every other device is signed out', { tag: '@critical' }, async ({ page, request, browser }) => {
    const oldEmail = await registerHousehold(page, request, 'Nate');
    const newEmail = newE2eAddress();

    // A second device, signed in as the same login before the change.
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await loginAs(otherPage, oldEmail, 'password123');

    await changeEmail(page, request, newEmail);

    // ⚠️ Still signed in here: the change bumps token_version, so without the replacement session
    // going through establishSession this lands on /login, signed out by its own success.
    await expect(page.getByText(/^Your email is now /)).toBeVisible();
    await expect(page).toHaveURL(/\/app\//);
    await expect(page.getByText(newEmail, { exact: true })).toBeVisible();

    // The other device's token is dead: its next request signs it out.
    await otherPage.reload();
    await expect(otherPage).toHaveURL(/\/login/);
    await other.close();

    await logout(page);
    await expectSignInRefused(page, oldEmail, 'password123');
    await loginAs(page, newEmail, 'password123');
  });

  test('a wrong password is refused in place, and nothing is sent', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');

    await openProfile(page);
    await page.getByRole('button', { name: 'Change email' }).click();
    const dialog = page.getByRole('dialog', { name: 'Change your email' });
    await dialog.getByLabel('New email').fill(newE2eAddress());
    await dialog.getByLabel('Current password').fill('not-my-password');
    await dialog.getByRole('button', { name: 'Send code' }).click();

    await expect(page.getByText("That isn't your current password.", { exact: true })).toBeVisible();
    // Never a 401: the person is still signed in, in the same dialog.
    await expect(page).toHaveURL(/\/app\//);
    await expect(dialog.getByLabel('New email')).toBeVisible();
  });

  test('a member changes their own email', async ({ page, request }) => {
    const ownerEmail = await registerHousehold(page, request, 'Nate');
    await addPerson(page, 'Sam');
    const { email: samEmail, password } = await addMemberLogin(page, request, ownerEmail, 'Sam');
    const samNew = newE2eAddress();

    await logout(page);
    await loginAs(page, samEmail, password);
    await changeEmail(page, request, samNew, password);
    await expect(page.getByText(samNew, { exact: true })).toBeVisible();

    await logout(page);
    await loginAs(page, samNew, password);
  });

  /**
   * Sets logged on another device while it was offline must survive that device being signed out
   * by the change. The outbox is keyed by (household, LOGIN), and the login is the same one under
   * its new address, so signing back in there sends them.
   */
  test("sets queued on another device survive its sign-out and send once it signs in with the new address", async ({ page, request, browser }) => {
    const oldEmail = await registerHousehold(page, request, 'Nate');
    const newEmail = newE2eAddress();

    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await loginAs(otherPage, oldEmail, 'password123');
    await pickExercise(otherPage, 'Barbell Bench Press');
    await goHardOffline(otherPage);
    await tapLogSet(otherPage);
    await dismissPrCelebration(otherPage);
    await expect(outboxCountText(otherPage, 1)).toBeVisible();

    await changeEmail(page, request, newEmail);

    // Back online with a dead token: the queued write's answer signs the device out.
    await goOnline(otherPage);
    await expect(otherPage).toHaveURL(/\/login/, { timeout: 30_000 });

    await loginAs(otherPage, newEmail, 'password123');
    await waitForOutboxDrain(otherPage);

    // The set reached the server: this device, which never had it queued, sees it.
    await page.goto('/app/log');
    await pickExercise(page, 'Barbell Bench Press');
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
    await other.close();
  });
});

test.describe("The old address's \"This wasn't me\" link", () => {
  async function secureLink(request: APIRequestContext, oldEmail: string) {
    const response = await request.get(`${await apiUrlOf(request)}/api/auth/test/pending-secure-link`, {
      params: { oldEmail },
      headers: { 'X-E2E-Test-Key': process.env.E2E_TEST_SUPPORT_KEY ?? '' },
    });
    expect(
      response.status(),
      `pending-secure-link failed for ${oldEmail} -- 404 covers a wrong E2E_TEST_SUPPORT_KEY and no confirmed change.`,
    ).toBe(200);
    return response.json() as Promise<{ changeId: number; token: string }>;
  }

  test('puts the old address back with a new password and signs everyone out', async ({ page, request, browser }) => {
    const oldEmail = await registerHousehold(page, request, 'Nate');
    const newEmail = newE2eAddress();
    // Whoever changed it: signed in under the new address on their own device.
    await changeEmail(page, request, newEmail);

    const { changeId, token } = await secureLink(request, oldEmail);
    const owner = await browser.newContext();
    const ownerPage = await owner.newPage();
    await ownerPage.goto(`/secure-account?c=${changeId}&t=${encodeURIComponent(token)}`);

    await expect(ownerPage.getByRole('heading', { name: 'Secure your account' })).toBeVisible();
    await expect(ownerPage.getByText(oldEmail, { exact: true })).toBeVisible();
    await ownerPage.getByLabel('New password', { exact: true }).fill('taken-back-123');
    await ownerPage.getByLabel('Confirm new password').fill('taken-back-123');
    await ownerPage.getByRole('button', { name: 'Secure my account' }).click();

    // It signs nobody in: the person signs in with what they just got back.
    await expect(ownerPage).toHaveURL(/\/login/);
    await expect(ownerPage.getByText(/^Secured\. Sign in as /)).toBeVisible();
    await loginAs(ownerPage, oldEmail, 'taken-back-123');

    // The device that made the change is signed out, and neither its address nor the old password
    // gets in any more.
    await page.reload();
    await expect(page).toHaveURL(/\/login/);
    await expectSignInRefused(page, newEmail, 'password123');
    await expectSignInRefused(page, oldEmail, 'password123');

    // Once only.
    await ownerPage.goto(`/secure-account?c=${changeId}&t=${encodeURIComponent(token)}`);
    await expect(ownerPage.getByRole('alert')).toContainText('This link no longer works');
    await owner.close();
  });

  test('a link that was never issued says it no longer works, and never signs anyone out', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');

    // Opened on a signed-in device: a refusal here must be a 403, which leaves this session alone.
    await page.goto('/secure-account?c=999999999&t=not-a-real-token');
    await expect(page.getByRole('alert')).toContainText('This link no longer works');

    await page.goto('/app/log');
    await expect(page).toHaveURL(/\/app\/log/);
  });
});
