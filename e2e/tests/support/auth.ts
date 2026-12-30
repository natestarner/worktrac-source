import { APIRequestContext, Page, Request as PlaywrightRequest, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { watchWrites } from './offline';

// randomUUID, not Math.random(): these addresses are typed into a real login form, so CodeQL traces
// the value into a credential context and reports js/insecure-randomness as HIGH severity -- which
// it did, three times, on the phase 6 PR. Nothing here is a secret (the password is a shared
// literal and the suffix only has to be unique), but a scanner that must be argued with on every
// auth PR is worse than a one-line change that removes the question. Collision resistance across a
// suite that registers hundreds of households per run is a free bonus.
//
// ⚠️ The `huddle+e2e-` PREFIX and the `@starner.co` domain are the halves that must NOT change --
// TestDataCleanupService matches on them from an independently-maintained copy of the literal.
// Only the unique suffix moved.
function uniqueSuffix() {
  return randomUUID().replace(/-/g, '').slice(0, 12);
}


// Registration now requires confirming a 6-digit emailed code before the account exists --
// this can't read a real inbox, so it drives the same test-support endpoint the backend
// exposes only in local/lower (TestSupportController), gated by a shared-secret header
// (E2E_TEST_SUPPORT_KEY) on top of the profile restriction. The backend's API URL is
// discovered the same way the app itself does at runtime -- fetching /config.json from the
// frontend's own origin -- rather than hardcoding or requiring a second env var here.
//
// Centralized here instead of duplicated per spec file: seven spec files previously each
// carried their own near-identical copy of this register-and-assert-redirect snippet.
//
// Recipient is a plus-addressed sub-address of a real mailbox (huddle@starner.co) the team
// controls specifically to receive e2e traffic, filed into its own folder by a mail rule on
// the "huddle+e2e-" prefix -- switched 2026-08-02 from e2e-<...>@example.com, which bounced
// every send (example.com can never resolve to a real mailbox) and counted against the sending
// domain's ACS reputation on every single e2e run. This "huddle+e2e-" prefix also matches
// EmailProperties.e2eNoopRecipientPattern, so EmailService skips the real ACS send for it
// entirely (see live-email-canary.spec.ts for the one deliberate exception, which passes its
// own emailOverride here specifically so it does NOT match that prefix). See
// TestDataCleanupService's CURRENT_EMAIL_PATTERN for the backend side of the cleanup pattern --
// broader than just this prefix (also covers live-email-canary's address), but the two must
// still stay in sync with whatever this function actually generates.
//
// emailOverride lets a caller supply its own address instead of the default e2e-noop'd pattern
// -- used only by live-email-canary.spec.ts, which needs an address that deliberately does NOT
// match the no-op pattern so it triggers a real send.
//
// keepWelcome skips the unconditional dismissal below -- used only by
// onboarding-tour.spec.ts, which needs the welcome modal still on screen to test it. Every other
// spec goes through this function not caring that the modal ever existed, which is the point.
export interface RegisterHouseholdOptions {
  emailOverride?: string;
  keepWelcome?: boolean;
  // Sign up through the real screens. For a spec that is ABOUT signing up, or that must prove the
  // screens still lead into the app, or that holds back something the app loads on opening (the
  // quick way waits for all of it). Everything else only needs the household to exist.
  throughScreens?: boolean;
}

const PASSWORD = 'password123';

// A new household, signed in on the Log tab with the welcome already answered.
//
// By default the sign-up requests are sent straight to the API and the page then opens with the
// session they return: the same register -> emailed code -> confirm-email requests the screens send,
// so the household is created by the same server code. Only the typing and the screens are skipped,
// about a second each on a busy machine. household-setup.spec.ts holds the two ways to the same result.
//
// The screens are used instead when a spec asks (throughScreens), needs the welcome (keepWelcome),
// checks the real email (emailOverride), or when this browser has already opened the app: a second
// sign-up there also has to clear the first household's saved data, which is the app's own job.
export async function registerHousehold(
  page: Page,
  request: APIRequestContext,
  personName: string,
  options: RegisterHouseholdOptions = {},
): Promise<string> {
  const { emailOverride, keepWelcome = false, throughScreens = false } = options;
  watchWrites(page);
  const email = emailOverride ?? `huddle+e2e-${Date.now()}-${uniqueSuffix()}@starner.co`;

  if (throughScreens || keepWelcome || emailOverride || !(await isUnusedBrowser(page))) {
    await signUpThroughScreens(page, request, personName, email, keepWelcome);
  } else {
    await signUpThroughApi(page, request, personName, email);
  }
  return email;
}

// robots.txt because it is on the app's own origin (so it shares its storage) without being the app.
// Every boot of the app writes to localStorage, so an empty one means it has never opened here.
async function isUnusedBrowser(page: Page): Promise<boolean> {
  await page.goto('/robots.txt');
  return page.evaluate(() => localStorage.length === 0);
}

async function signUpThroughApi(page: Page, request: APIRequestContext, personName: string, email: string) {
  const configResponse = await request.get('/config.json');
  const { apiUrl } = await configResponse.json();

  const registered = await request.post(`${apiUrl}/api/auth/register`, {
    data: { accountName: '', email, password: PASSWORD, personName },
  });
  expect(registered.status(), `register failed: ${await registered.text()}`).toBe(200);
  const code = await fetchPendingCode(request, apiUrl, email);
  const confirmed = await request.post(`${apiUrl}/api/auth/confirm-email`, { data: { email, code } });
  expect(confirmed.status(), `confirm-email failed: ${await confirmed.text()}`).toBe(200);
  const { token } = await confirmed.json();

  // What the confirm screen leaves on the device that the app's next boot does not write for itself:
  // the session (api/client.js) and how this device signed in (lib/lastSignInMethod.js).
  await page.evaluate((sessionToken) => {
    localStorage.setItem('workout-tracker-token', sessionToken);
    localStorage.setItem('huddle-last-sign-in-method', 'password');
    localStorage.setItem('huddle-sign-in-methods', '["password"]');
  }, token);
  const loaded = firstLoad(page);
  await page.goto('/app/log');
  // The signed-in app itself, not its loading skeleton.
  await expect(page.locator('main#main-content')).toBeVisible();
  await loaded();
}

// Waits for everything a new household's app loads when it opens: the library, routines, History and
// the rest. Many specs go offline as their very next step, on the premise that the device has them.
// Signing up through the screens used to leave that time by accident (answering the welcome took
// longer than the requests); without this, those specs went offline with half of it still coming.
//
// Every /api request started since, not a list of them, so a new one is waited for too. The History
// sync is the marker that they have all been sent: they go out together, once the person is known.
function firstLoad(page: Page): () => Promise<void> {
  const waiting = new Set<PlaywrightRequest>();
  let historySent = false;
  const sent = (r: PlaywrightRequest) => {
    if (!new URL(r.url()).pathname.startsWith('/api/')) return;
    waiting.add(r);
    if (/\/api\/people\/\d+\/history\/sync$/.test(r.url())) historySent = true;
  };
  const answered = (r: PlaywrightRequest) => void waiting.delete(r);
  page.on('request', sent);
  page.on('requestfinished', answered);
  page.on('requestfailed', answered);
  return async () => {
    await expect
      .poll(() => (historySent ? [...waiting].map((r) => new URL(r.url()).pathname) : ['History not asked for yet']), {
        message: "the new household's first load (a spec that holds one of these needs throughScreens)",
        intervals: [20, 50, 100],
      })
      .toEqual([]);
    page.off('request', sent);
    page.off('requestfinished', answered);
    page.off('requestfailed', answered);
  };
}

async function signUpThroughScreens(
  page: Page,
  request: APIRequestContext,
  personName: string,
  email: string,
  keepWelcome: boolean,
) {
  await page.goto('/register');
  await page.getByPlaceholder('e.g. Alex').fill(personName);
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByPlaceholder('At least 8 characters').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/confirm-email/);

  const configResponse = await request.get('/config.json');
  const { apiUrl } = await configResponse.json();
  const code = await fetchPendingCode(request, apiUrl, email);

  // The sixth digit submits by itself (ConfirmEmailPage), so there is no Confirm to tap.
  await page.getByLabel('Verification code', { exact: true }).fill(code);
  await expect(page).toHaveURL(/\/app\/log/);

  // Every fresh registration arms the first-run welcome modal, so it lands in front of every
  // sign-up through the screens. Dismissed UNCONDITIONALLY, never behind an
  // `if (await modal.isVisible())` -- isVisible() has NO auto-waiting, and "right now" is the
  // instant the URL assertion above passed, which is before the modal has necessarily mounted
  // (ProtectedRoute gates on rehydrate, AppShell returns null until activePersonId resolves, and
  // the flag itself is read in an effect). That is a coin flip baked into every spec that runs
  // through this helper, and losing it leaves the modal to eat the spec's NEXT click and fail
  // elsewhere with "intercepts pointer events" -- the exact signature frontend-core.md records
  // twice already. click() carries Playwright's own actionability wait, so the unconditional
  // version is the deterministic one, and it encodes the invariant rather than merely working
  // around it.
  if (!keepWelcome) {
    await page.getByRole('button', { name: 'Let’s go' }).click();
    await expect(page.getByRole('dialog', { name: 'Welcome to Huddle' })).toBeHidden();
  }
}

// Puts a household on any tier (or back on Free) without Stripe existing at all -- the same escape
// hatch e2eNoopRecipientPattern provides for real email sends, and the reason this suite needs no
// Stripe credentials in any environment.
//
// The backend writes `comped`, so a household set to a paid tier here is entitled through the SAME
// single derivation a paying one uses (SubscriptionService.isEntitled). A spec that passes against
// this is exercising the real entitlement path rather than a fixture built for tests.
//
// clientSeats is only meaningful on a tier that HAS seats. Omitting it means "that tier's default",
// which for PRO is unlimited -- the shape a spec wants unless it is specifically testing the
// ceiling.
export async function setBillingPlan(
  request: APIRequestContext,
  email: string,
  plan: 'FREE' | 'PLUS' | 'PRO',
  clientSeats?: number,
  // A paying subscription billed by this source instead of a comp (In-App Purchase specs).
  source?: 'STRIPE' | 'APP_STORE',
): Promise<void> {
  const configResponse = await request.get('/config.json');
  const { apiUrl } = await configResponse.json();
  const params = new URLSearchParams({ email, plan });
  if (clientSeats !== undefined) {
    params.set('clientSeats', String(clientSeats));
  }
  if (source !== undefined) {
    params.set('source', source);
  }
  const response = await request.post(
    `${apiUrl}/api/auth/test/billing-plan?${params.toString()}`,
    { headers: { 'X-E2E-Test-Key': process.env.E2E_TEST_SUPPORT_KEY ?? '' } },
  );
  // 404 is what this endpoint returns for a wrong/missing key as well as an unknown email, so a
  // misconfigured E2E_TEST_SUPPORT_KEY surfaces here rather than as a confusing assertion failure
  // three lines later in whatever spec called this.
  expect(response.status(), `setBillingPlan failed -- check E2E_TEST_SUPPORT_KEY`).toBe(204);
}

// Gives an existing person in an existing household their own MEMBER login, and signs in as them.
//
// ⚠️ The email MUST come from the same generator registerHousehold uses. TestDataCleanupService
// reaps e2e users by the `huddle+%@starner.co` pattern, and that pattern is an independently
// maintained copy of the literal this file produces -- an address outside it leaves a real user
// row in lower forever, surfacing much later as an unrelated FK failure during some other
// cleanup. A member's user row in particular OUTLIVES the household it was invited to.
//
// Drives the same profile-gated, shared-secret test-support route as setBillingPlan, because the
// invite flow does not exist yet (phase 7 builds it). What it creates is a REAL user and a REAL
// membership, so a spec using this exercises the same AccountAccessService resolution and the same
// guards a genuine member will hit.
// memberEmailOverride attaches an EXISTING credential to this household instead of minting a new
// one -- the shape that makes one login belong to two households, which is what phase 6 is about.
// The backend reuses a matching user row rather than creating a second, and leaves its password
// alone, so the caller must pass an address whose password is already the shared 'password123'.
// plan picks which paid tier the household is put on first. It defaults to PLUS because that is
// the cheapest tier member logins work on; a spec testing PRO behaviour passes 'PRO' so the
// household is never momentarily on a tier that cannot do what the spec is about to assert.
export async function addMemberLogin(
  page: Page,
  request: APIRequestContext,
  ownerEmail: string,
  personName: string,
  memberEmailOverride?: string,
  plan: 'PLUS' | 'PRO' = 'PLUS',
): Promise<{ email: string; password: string }> {
  const email = memberEmailOverride
    ?? `huddle+e2e-member-${Date.now()}-${uniqueSuffix()}@starner.co`;
  const password = 'password123';

  // ⚠️ A PAID TIER FIRST. Member logins are a paid feature (PlanFeature.MEMBER_LOGINS): a member in
  // a Free household is PAUSED and refused on every route, so a spec that minted one against a
  // freshly-registered (therefore Free) household would be testing the pause rather than whatever
  // it says it tests. Registration creates a Free subscription, so this is needed for every caller,
  // and doing it here rather than in each spec is what stops the next one forgetting.
  await setBillingPlan(request, ownerEmail, plan);

  const configResponse = await request.get('/config.json');
  const { apiUrl } = await configResponse.json();
  const params = new URLSearchParams({ ownerEmail, personName, memberEmail: email, password });
  const response = await request.post(`${apiUrl}/api/auth/test/member?${params.toString()}`, {
    headers: { 'X-E2E-Test-Key': process.env.E2E_TEST_SUPPORT_KEY ?? '' },
  });
  // 404 covers a wrong key, an unknown owner AND an unknown person name, so a typo in any of the
  // three surfaces here rather than as a confusing assertion three lines into the spec.
  expect(
    response.status(),
    `addMemberLogin failed for owner=${ownerEmail} person=${personName}. `
      + '404 covers a wrong E2E_TEST_SUPPORT_KEY, an unknown owner AND an unknown person name, '
      + 'so check all three; '
      + "409 means that person already has a login -- naming the OWNER's own person does this. "
      + `Body: ${await response.text()}`,
  ).toBe(204);

  return { email, password };
}

// Flips accounts.members_see_everyone through the REAL endpoint a trainer uses:
// PUT /api/account/member-visibility, MANAGE_HOUSEHOLD, so the OWNER and deliberately not a
// MANAGER.
//
// ⚠️ This drove a profile-gated test-support route until Pro existed, because the column had no
// setter and no endpoint at all (V66). That route is now DELETED rather than left beside this one:
// it wrote the column directly, skipping the plan gate, so it could put a household into a state
// the product itself cannot reach -- and the OFF path is precisely where that distinction is the
// whole point. Two writers for one setting is the bug, per resilience.md's "reuse the mechanism".
//
// So the household must already be on a tier that HAS PlanFeature.PRIVATE_MEMBERS. Free and Plus
// answer 409, which is a promise those tiers make to the families on them.
export async function setMemberVisibility(
  request: APIRequestContext,
  ownerEmail: string,
  membersSeeEveryone: boolean,
): Promise<void> {
  const configResponse = await request.get('/config.json');
  const { apiUrl } = await configResponse.json();

  // Signed in as the owner over the API rather than reusing the page's session: this helper is
  // called from specs that are about to sign in AS SOMEBODY ELSE, and one that had already done so
  // would otherwise silently send a member's token at an owner-only route.
  const login = await request.post(`${apiUrl}/api/auth/login`, {
    data: { email: ownerEmail, password: 'password123' },
  });
  expect(login.status(), `setMemberVisibility could not sign in as ${ownerEmail}`).toBe(200);
  const { token } = await login.json();

  const response = await request.put(`${apiUrl}/api/account/member-visibility`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { membersSeeEveryone },
  });
  expect(
    response.status(),
    `setMemberVisibility failed for ${ownerEmail}. `
      + '409 means this household is not on a tier whose members can be private -- call '
      + "setBillingPlan(request, ownerEmail, 'PRO') first. "
      + `Body: ${await response.text()}`,
  ).toBe(200);
}

// Signs in through the real login form, so a spec exercises the same path a member actually uses.
export async function loginAs(page: Page, email: string, password: string): Promise<void> {
  watchWrites(page);
  await page.goto('/login');
  // LoginPage's placeholders are "Email"/"Password"; RegisterPage's are the you@example.com /
  // "At least 8 characters" pair registerHousehold uses. They are different screens.
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/log/);
}

// TestCodeCache (see TestCodeCache.java) keeps codes in the database, written in the same
// transaction as the registration or reset that issued them -- so by the time that request has
// answered, every backend replica can read the code back. (It used to be an in-memory map, which a
// second replica, or lower scaling from zero, made intermittently empty; this used to retry for 10s
// to paper over that.)
export async function fetchPendingCode(request: APIRequestContext, apiUrl: string, email: string): Promise<string> {
  const response = await request.get(`${apiUrl}/api/auth/test/pending-code`, {
    params: { email },
    headers: { 'X-E2E-Test-Key': process.env.E2E_TEST_SUPPORT_KEY ?? '' },
  });
  expect(response.ok(), `No pending code for ${email} (status ${response.status()})`).toBeTruthy();
  const { code } = await response.json();
  return code;
}

export type EmailOutcome = { status: 'SENT' | 'FAILED'; messageId: string | null; detail: string | null };

// Backs live-email-canary.spec.ts -- polls the registration_events audit trail (via
// TestSupportController's /api/auth/test/email-outcome) for the real outcome of a verification
// email send, since a successful register+confirm alone can't distinguish a real send from a
// no-op'd or failed one (the code is written to TestCodeCache synchronously, independent of the
// async email dispatch). A longer deadline than fetchPendingCode's: this is waiting on a real
// external network round trip to Azure Communication Services, not just an in-memory cache write.
// 30s, not 20s: confirmed too tight against real lower conditions (a 404-then-retry-succeeds
// flake against the deployed lower environment, most likely lower's Container App scaling from
// zero on a cold run) -- the same "real external call needs a re-tuned timeout" lesson the SDLC
// guide's registration section already documents.
export async function fetchEmailOutcome(request: APIRequestContext, apiUrl: string, email: string): Promise<EmailOutcome> {
  const deadline = Date.now() + 30_000;
  while (true) {
    const response = await request.get(`${apiUrl}/api/auth/test/email-outcome`, {
      params: { email },
      headers: { 'X-E2E-Test-Key': process.env.E2E_TEST_SUPPORT_KEY ?? '' },
    });
    if (response.ok()) {
      return await response.json();
    }
    if (Date.now() >= deadline) {
      throw new Error(`No email outcome recorded for ${email} within 20s (last status: ${response.status()})`);
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}

// Switches an unreleased feature on (or off) for the household this email OWNS, through the same
// EarlyAccessService write the admin portal makes (V137). The app learns it from its next /me, so
// reload after calling this on a page that is already signed in.
export async function setEarlyAccess(
  request: APIRequestContext,
  ownerEmail: string,
  feature = 'family_routines',
  enabled = true,
): Promise<void> {
  const configResponse = await request.get('/config.json');
  const { apiUrl } = await configResponse.json();
  const params = new URLSearchParams({ email: ownerEmail, feature, enabled: String(enabled) });
  const response = await request.post(`${apiUrl}/api/auth/test/early-access?${params.toString()}`, {
    headers: { 'X-E2E-Test-Key': process.env.E2E_TEST_SUPPORT_KEY ?? '' },
  });
  expect(response.status(), `setEarlyAccess failed -- check E2E_TEST_SUPPORT_KEY and that ${ownerEmail} owns a household`).toBe(204);
}

// Makes this login a creator, who may put cover photos on their own routines and programs. Not Huddle's own, so
// nothing changes in anybody's Explore.
export async function makeCreator(request: APIRequestContext, email: string): Promise<void> {
  const { apiUrl } = await (await request.get('/config.json')).json();
  const response = await request.post(`${apiUrl}/api/auth/test/creator?${new URLSearchParams({ email })}`, {
    headers: { 'X-E2E-Test-Key': process.env.E2E_TEST_SUPPORT_KEY ?? '' },
  });
  expect(response.status(), `makeCreator failed for ${email}`).toBe(204);
}
