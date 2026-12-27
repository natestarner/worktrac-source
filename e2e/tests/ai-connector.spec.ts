import { APIRequestContext, Page, expect, test } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import { addMemberLogin, registerHousehold, setBillingPlan } from './support/auth';
import { addPerson } from './support/people';

// The AI connector end to end through the real consent page: an AI app (here a loopback client,
// the way Claude Code connects) registers, sends the browser to Huddle, the person picks whose
// training to share and taps Allow, and the app swaps the code for tokens and calls /mcp.
// docs/architecture/ai-connector.md. The backend's AiConnectFlowTest pins the protocol rules; this
// pins that the screens drive them.

const CALLBACK = 'http://127.0.0.1:47123/callback';

async function backendOrigin(request: APIRequestContext): Promise<string> {
  const { apiUrl } = await (await request.get('/config.json')).json();
  // Local dev serves the API through Vite's proxy (apiUrl ""), which forwards /api only; /oauth and
  // /mcp are reached directly (scripts/e2e.sh exports the worktree's backend port).
  return apiUrl || process.env.E2E_BACKEND_URL || 'http://localhost:8080';
}

function pkce() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

async function startConnection(request: APIRequestContext, api: string) {
  const registration = await request.post(`${api}/oauth/register`, {
    data: { redirect_uris: [CALLBACK], client_name: 'Zorp Agent' },
  });
  expect(registration.status()).toBe(201);
  const clientId = (await registration.json()).client_id as string;
  const { verifier, challenge } = pkce();
  const params = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, state: 'zorp-state',
    code_challenge: challenge, code_challenge_method: 'S256', scope: 'huddle.read',
  });
  const authorize = await request.get(`${api}/oauth/authorize?${params}`, { maxRedirects: 0 });
  expect(authorize.status()).toBe(302);
  const consentUrl = new URL(authorize.headers()['location']);
  return { clientId, verifier, consentPath: `${consentUrl.pathname}${consentUrl.search}` };
}

async function allowAndCatchCode(page: Page): Promise<string> {
  let callback = '';
  await page.route('http://127.0.0.1:47123/**', (route) => {
    callback = route.request().url();
    return route.fulfill({ status: 200, contentType: 'text/plain', body: 'connected' });
  });
  // Allow waits for "I'm 18 or older", which starts unticked for every login.
  const adult = page.getByRole('checkbox', { name: 'I’m 18 or older' });
  await expect(adult).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Allow' })).toBeDisabled();
  await adult.check();
  await page.getByRole('button', { name: 'Allow' }).click();
  await expect.poll(() => callback).toContain('code=');
  // The AI app's page has opened: leaving sooner is cut off by it.
  await page.waitForURL(/\/callback\?/);
  const url = new URL(callback);
  expect(url.searchParams.get('state')).toBe('zorp-state');
  return url.searchParams.get('code') as string;
}

async function exchange(request: APIRequestContext, api: string, clientId: string, verifier: string, code: string) {
  const response = await request.post(`${api}/oauth/token`, {
    form: { grant_type: 'authorization_code', code, redirect_uri: CALLBACK, client_id: clientId, code_verifier: verifier },
  });
  expect(response.status()).toBe(200);
  return (await response.json()).access_token as string;
}

async function callTool(request: APIRequestContext, api: string, token: string, name: string, args = {}) {
  return request.post(`${api}/mcp`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream' },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  });
}

test.describe('Connecting an AI app', () => {
  test.beforeEach(async ({ request }) => {
    const api = await backendOrigin(request);
    const metadata = await request.get(`${api}/.well-known/oauth-authorization-server`);
    test.skip(metadata.status() === 404, 'The AI connector is switched off in this environment.');
  });

  test('the owner shares themselves and a child, and the AI app reads exactly them', async ({ page, request }) => {
    const email = await registerHousehold(page, request, 'Nate');
    await setBillingPlan(request, email, 'PLUS');
    // A child with no login.
    await addPerson(page, 'Zorp Kid');

    // Before anything is connected, Settings still says what is available: Claude, ChatGPT and Grok,
    // each with a way to set it up. (That Settings re-asks after a connection is made elsewhere
    // is AiConnectionsSection.test.jsx's job: this visit does not reproduce the stale list.)
    await page.goto('/app/settings/ai');
    await expect(page.getByTestId('ai-available-app')).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Set up Claude' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Set up ChatGPT' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Set up Grok' })).toBeVisible();

    const api = await backendOrigin(request);
    const { clientId, verifier, consentPath } = await startConnection(request, api);
    await page.goto(consentPath);

    await expect(page.getByRole('heading', { name: 'Connect Zorp Agent (on this computer) to Huddle' })).toBeVisible();
    // Only "you" starts ticked.
    await expect(page.getByRole('checkbox', { name: /Nate/ })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: /Zorp Kid/ })).not.toBeChecked();
    await page.getByRole('checkbox', { name: /Zorp Kid/ }).check();

    const code = await allowAndCatchCode(page);
    const token = await exchange(request, api, clientId, verifier, code);

    const household = await (await callTool(request, api, token, 'get_household')).json();
    const names = household.result.structuredContent.people.map((p: { name: string }) => p.name);
    expect(names.sort()).toEqual(['Nate', 'Zorp Kid']);

    // Settings lists it, and Disconnect ends it on the next call.
    await page.goto('/app/settings/ai');
    const row = page.getByTestId('ai-connection');
    await expect(row).toContainText('Reads: Nate, Zorp Kid');
    await row.getByRole('button', { name: 'Disconnect Zorp Agent (on this computer)' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click();
    await expect(page.getByTestId('ai-connection')).toHaveCount(0);
    expect((await callTool(request, api, token, 'get_household')).status()).toBe(401);
  });

  test('a member login sees only themselves on the consent page, and their connection in Settings', async ({ page, request, browser }) => {
    const email = await registerHousehold(page, request, 'Nate');
    await setBillingPlan(request, email, 'PLUS');
    await addPerson(page, 'Zorp Sam');
    const member = await addMemberLogin(page, request, email, 'Zorp Sam');

    const api = await backendOrigin(request);
    const { consentPath } = await startConnection(request, api);
    const memberContext = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const memberPage = await memberContext.newPage();
    // Signed out: the consent page sends them to sign in, then straight back.
    await memberPage.goto(consentPath);
    await expect(memberPage).toHaveURL(/\/login/);
    await expect(memberPage.getByText('Sign in to Huddle to choose what your AI app can read.')).toBeVisible();
    await memberPage.getByLabel('Email', { exact: true }).fill(member.email);
    await memberPage.getByLabel('Password', { exact: true }).fill(member.password);
    await memberPage.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(memberPage).toHaveURL(/\/connect\?request=/);

    // Themselves, and the 18-or-older confirmation; nobody else in the household.
    await expect(memberPage.getByRole('checkbox')).toHaveCount(2);
    await expect(memberPage.getByRole('checkbox', { name: /Zorp Sam/ })).toBeChecked();

    // A member sees their own connection in App Settings, not only the account holder.
    await allowAndCatchCode(memberPage);
    await memberPage.goto('/app/settings/ai');
    await expect(memberPage.getByTestId('ai-connection')).toContainText('Reads: Zorp Sam');
    await memberContext.close();
  });
});
