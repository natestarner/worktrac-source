/* Several people signed in to Huddle at once, each in their own browser window, to look around by hand.
 *
 *   node tools/test-windows.mjs start [--target local|lower] [--only owner,max]
 *   node tools/test-windows.mjs do <who> 'return await page.title()'    run steps in that window
 *   node tools/test-windows.mjs shot <who|all> [folder]                 take pictures
 *   node tools/test-windows.mjs stop                                    close, and delete the households
 *
 * `start` signs up new throwaway households and keeps the windows open until `stop`, so each later
 * command carries on where the last one left off. Every window is a separate browser profile: its own
 * session, saved data and offline queue, like its own device.
 *
 * No password is kept anywhere but the run's own state file, outside the repo. The households need the
 * test-support key (TestSupportController; it does not exist in production). On local it comes from
 * application-local.yml. Lower's stays in GitHub: without E2E_TEST_SUPPORT_KEY here, `start` asks the
 * "Test people on lower" workflow to make the households, and it sends the sign-ins back locked to a
 * key made for this one run (`make` below). The repo and its artifacts are public, so nothing readable
 * may ever go into either.
 *
 * ⚠️ NOTHING HERE MAY REACH A REAL INBOX: every address matches lower's e2e-noop-recipient-pattern,
 * and `stop` refuses to delete anything else.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  constants, createCipheriv, createDecipheriv, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes,
} from 'node:crypto';
import {
  existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { Api } from '../barrage/lib/api.mjs';
import { LOWER, localTarget, localTestSupportKey, sleep } from '../barrage/lib/config.mjs';

const DIR = path.join(os.homedir(), '.worktrac', 'test-windows');
const STATE = path.join(DIR, 'state.json');
const ASKS = path.join(DIR, 'asks');
const CLOUD_CHROMIUM = '/opt/pw-browsers/chromium';
const ADDRESS = /^huddle\+e2e-windows-[a-z0-9-]+@starner\.co$/;

// Who is signed in, and what each window is good for.
const CAST = {
  owner: { size: [1280, 860], about: 'Nate, runs a Plus family' },
  max: { size: [390, 844], about: 'Max, trusted member of that family' },
  lily: { size: [390, 844], about: 'Lily, regular member of that family' },
  trainer: { size: [1280, 860], about: 'Trainer on Pro' },
  client: { size: [390, 844], about: 'that trainer\'s client, private' },
  plus: { size: [820, 1180], dark: true, about: 'John, alone on Plus, dark mode' },
  free: { size: [390, 844], about: 'Solo, Free plan' },
};

const [command, ...args] = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const readState = () => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : null);
const saveState = (state) => writeFileSync(STATE, JSON.stringify(state, null, 1), { mode: 0o600 });

function targetFor(name = 'local') {
  if (name === 'local') return { ...localTarget(), key: localTestSupportKey() };
  if (name === 'lower') return { ...LOWER, key: process.env.E2E_TEST_SUPPORT_KEY || null };
  throw new Error(`unknown target "${name}": local or lower`); // never production
}

// ---------------------------------------------------------------- households

const address = (who) => `huddle+e2e-windows-${who}-${Date.now()}-${randomBytes(3).toString('hex')}@starner.co`;
const newPassword = () => `Windows-${randomBytes(18).toString('hex')}-1`;

async function signUp(target, state, who, personName, plan) {
  const email = address(who);
  const password = newPassword();
  state.logins[who] = { email, password, owns: true };
  saveState(state); // before the sign-up finishes, so a killed run can still be cleaned up
  const support = new Api(target.api, { testSupportKey: target.key });
  await support.ok('POST', '/api/auth/register', { accountName: '', email, password, personName });
  const { code } = await support.ok('GET', `/api/auth/test/pending-code?email=${encodeURIComponent(email)}`);
  await support.ok('POST', '/api/auth/confirm-email', { email, code });
  await support.ok('POST', `/api/auth/test/billing-plan?email=${encodeURIComponent(email)}&plan=${plan}`);
  return { email, support, api: await Api.login(target.api, email, password) };
}

async function addMember(state, household, who, personName, role) {
  const person = await household.api.ok('POST', '/api/people', { name: personName });
  const email = address(who);
  const password = newPassword();
  state.logins[who] = { email, password };
  saveState(state);
  const query = new URLSearchParams({ ownerEmail: household.email, personName, memberEmail: email, password });
  await household.support.ok('POST', `/api/auth/test/member?${query}`);
  if (role) await household.api.ok('PUT', `/api/account/logins/${person.id}/role`, { role });
}

async function makeHouseholds(target, state, wanted) {
  const any = (...who) => who.some((w) => wanted.includes(w));
  // All of them settle before a failure is reported: whoever cleans up must see every sign-up.
  const results = await Promise.allSettled([
    any('owner', 'max', 'lily') && (async () => {
      const family = await signUp(target, state, 'owner', 'Nate', 'PLUS');
      await addMember(state, family, 'max', 'Max', 'MANAGER');
      await addMember(state, family, 'lily', 'Lily');
      const query = new URLSearchParams({ email: family.email, feature: 'family_routines', enabled: 'true' });
      await family.support.ok('POST', `/api/auth/test/early-access?${query}`);
    })(),
    any('trainer', 'client') && (async () => {
      const gym = await signUp(target, state, 'trainer', 'Trainer', 'PRO');
      await addMember(state, gym, 'client', 'Client');
      await gym.api.ok('PUT', '/api/account/member-visibility', { membersSeeEveryone: false });
    })(),
    any('plus') && signUp(target, state, 'plus', 'John', 'PLUS'),
    any('free') && signUp(target, state, 'free', 'Solo', 'FREE'),
  ]);
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}

async function deleteHouseholds(state) {
  const left = [];
  for (const [who, { email, password, owns }] of Object.entries(state.logins)) {
    if (!owns) continue; // a member's login goes with lower's own two-week sweep
    if (!ADDRESS.test(email)) throw new Error(`refusing to delete ${who}: not one of this tool's own`);
    try {
      const api = await Api.login(state.api, email, password);
      const r = await api.req('DELETE', '/api/account', { confirmationText: 'DELETE', password });
      if (r.status !== 204) left.push(who);
    } catch (error) {
      if (!/login refused: 401/.test(error.message)) left.push(who); // 401: the sign-up never finished
    }
  }
  return left;
}

// ---------------------------------------------------------------- made by GitHub, for lower

const REPO = 'natestarner/worktrac-source';
const WORKFLOW = 'lower-test-people.yml';
const padded = (key) => ({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' });

function lock(value, publicKey) {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  const parts = { key: publicEncrypt(padded(publicKey), key), iv, tag: cipher.getAuthTag(), data };
  return JSON.stringify(Object.fromEntries(Object.entries(parts).map(([name, part]) => [name, part.toString('base64')])));
}

function unlock(text, privateKey) {
  const part = Object.fromEntries(Object.entries(JSON.parse(text)).map(([name, b64]) => [name, Buffer.from(b64, 'base64')]));
  const decipher = createDecipheriv('aes-256-gcm', privateDecrypt(padded(privateKey), part.key), part.iv, { authTagLength: 16 });
  decipher.setAuthTag(part.tag);
  return JSON.parse(Buffer.concat([decipher.update(part.data), decipher.final()]).toString());
}

async function askGitHub(wanted) {
  const gh = (...parts) => execFileSync('gh', ['api', ...parts], { maxBuffer: 1 << 24 });
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 3072, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const request = randomBytes(6).toString('hex');
  gh('-X', 'POST', `repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, '-f', 'ref=main',
    '-f', `inputs[request]=${request}`, '-f', `inputs[only]=${wanted.join(',')}`, '-f', `inputs[public_key]=${publicKey}`);
  console.log('GitHub is making the test people (a minute or two)...');
  for (let i = 0; i < 60; i += 1) {
    await sleep(5000);
    const { artifacts } = JSON.parse(gh(`repos/${REPO}/actions/artifacts?name=test-people-${request}`));
    if (!artifacts.length) continue;
    const zip = path.join(DIR, 'people.zip');
    writeFileSync(zip, gh(`repos/${REPO}/actions/artifacts/${artifacts[0].id}/zip`));
    return unlock(execFileSync('unzip', ['-p', zip]).toString(), privateKey);
  }
  throw new Error(`no answer after 5 minutes: look at the "Test people on lower" runs in GitHub (request ${request})`);
}

// ---------------------------------------------------------------- windows (the process that stays)

async function serve() {
  const state = readState();
  const windows = {};
  for (const who of state.wanted) {
    const { size, dark } = CAST[who];
    const context = await chromium.launchPersistentContext(path.join(DIR, 'profiles', who), {
      viewport: { width: size[0], height: size[1] },
      deviceScaleFactor: 2,
      hasTouch: size[0] < 1000,
      colorScheme: dark ? 'dark' : 'light',
      // A cloud session brings its own Chromium, which may not be the build this Playwright asks for.
      ...(existsSync(CLOUD_CHROMIUM) ? { executablePath: CLOUD_CHROMIUM } : {}),
      ...(state.target === 'lower' && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {}),
    });
    windows[who] = context.pages()[0] ?? await context.newPage();
  }
  // The real sign-in screen, everyone at the same time.
  await Promise.all(Object.entries(windows).map(async ([who, page]) => {
    await page.goto(`${state.app}/login`);
    await page.getByLabel('Email', { exact: true }).fill(state.logins[who].email);
    await page.getByLabel('Password', { exact: true }).fill(state.logins[who].password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL(/\/app\/log/, { timeout: 90000 });
    await page.locator('main#main-content').waitFor();
  }));

  const AsyncFunction = (async () => {}).constructor;
  const answer = async ({ action, who, steps, file }) => {
    if (action === 'stop') return Promise.all(Object.values(windows).map((page) => page.context().close())).then(() => null);
    const page = windows[who];
    if (!page) throw new Error(`no window for "${who}": ${Object.keys(windows).join(', ')}`);
    if (action === 'shot') { await page.screenshot({ path: file }); return file; }
    return (await new AsyncFunction('page', 'windows', steps)(page, windows)) ?? null;
  };
  // Commands arrive as files in the run's own folder, which only this user can open. No port, so
  // nothing else on the machine or the network can drive a signed-in window.
  mkdirSync(ASKS, { recursive: true, mode: 0o700 });
  saveState({ ...readState(), pid: process.pid });
  for (let open = true; open; await sleep(50)) {
    for (const name of readdirSync(ASKS).filter((n) => n.endsWith('.ask'))) {
      const file = path.join(ASKS, name);
      const asked = JSON.parse(readFileSync(file, 'utf8'));
      rmSync(file);
      const reply = (value) => put(file.replace(/ask$/, 'answer'), value);
      const done = answer(asked).then((value) => reply({ value }), (error) => reply({ error: error.message }));
      if (asked.action === 'stop') { await done; open = false; }
    }
  }
  process.exit(0);
}

// Renamed into place, so a reader never sees half a file.
function put(file, value) {
  writeFileSync(`${file}.part`, JSON.stringify(value), { mode: 0o600 });
  renameSync(`${file}.part`, file);
}

const running = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

async function ask(action, more = {}) {
  const state = readState();
  if (!state?.pid || !running(state.pid)) throw new Error('no windows are open: run "stop", then "start"');
  const file = path.join(ASKS, `${Date.now()}-${randomBytes(4).toString('hex')}.ask`);
  put(file, { action, ...more });
  const answerFile = file.replace(/ask$/, 'answer');
  while (!existsSync(answerFile)) {
    if (!running(state.pid)) throw new Error('the windows closed: run "stop", then "start"');
    await sleep(25);
  }
  const { value, error } = JSON.parse(readFileSync(answerFile, 'utf8'));
  rmSync(answerFile);
  if (error) throw new Error(error);
  return value;
}

// ---------------------------------------------------------------- commands

const commands = {
  async start() {
    if (readState()) throw new Error('windows are already open, or a run was cut off: run "stop" first');
    const target = targetFor(option('--target'));
    const wanted = option('--only')?.split(',') ?? Object.keys(CAST);
    const unknown = wanted.find((who) => !Object.hasOwn(CAST, who));
    if (unknown) throw new Error(`unknown window "${unknown}": ${Object.keys(CAST).join(', ')}`);
    mkdirSync(DIR, { recursive: true, mode: 0o700 });
    const state = { target: target.name, app: target.app, api: target.api, wanted, logins: {} };
    saveState(state);
    if (target.name === 'lower' && !target.key) {
      state.logins = await askGitHub(wanted);
      saveState(state);
    } else {
      await makeHouseholds(target, state, wanted);
    }
    const logFile = path.join(DIR, 'windows.log');
    const out = openSync(logFile, 'w');
    const windows = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve'], { detached: true, stdio: ['ignore', out, out] });
    windows.unref();
    for (let i = 0; !readState().pid; i += 1) {
      if (i > 240 || windows.exitCode !== null) throw new Error(`the windows didn't open: see ${logFile}`);
      await sleep(500);
    }
    for (const who of wanted) console.log(`${who.padEnd(8)} ${CAST[who].about}`);
  },
  serve,
  // Run by the workflow, which has lower's key: makes the households and writes their sign-ins to a
  // file only the asking run can open. Prints no address and no password.
  async make() {
    const target = targetFor(option('--target') ?? 'lower');
    const wanted = (process.env.ONLY || Object.keys(CAST).join(',')).split(',');
    if (wanted.some((who) => !Object.hasOwn(CAST, who))) throw new Error('unknown window asked for');
    mkdirSync(DIR, { recursive: true, mode: 0o700 });
    const state = { target: target.name, app: target.app, api: target.api, wanted, logins: {} };
    try {
      await makeHouseholds(target, state, wanted);
      writeFileSync(args[0], lock(state.logins, process.env.PUBLIC_KEY));
    } catch (error) {
      await deleteHouseholds(state);
      // The log is public and a request's address can carry a sign-in, so only its route and status.
      const route = /^([A-Z]+ \/[\w/-]+)\S* -> (\d+)/.exec(error.message);
      throw new Error(`making the households failed${route ? `: ${route[1]} answered ${route[2]}` : ''}`);
    } finally {
      rmSync(DIR, { recursive: true, force: true });
    }
    console.log(`made ${wanted.length} test people`);
  },
  async do() {
    const value = await ask('do', { who: args[0], steps: args[1] });
    if (value !== null) console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 1));
  },
  async shot() {
    const folder = path.resolve(args[1] ?? '.');
    mkdirSync(folder, { recursive: true });
    const who = args[0] === 'all' ? readState().wanted : [args[0]];
    console.log((await Promise.all(who.map((w) => ask('shot', { who: w, file: path.join(folder, `${w}.png`) })))).join('\n'));
  },
  async stop() {
    const state = readState();
    if (!state) return console.log('nothing is open');
    if (state.pid) await ask('stop').catch(() => {});
    const left = await deleteHouseholds(state);
    if (left.length) throw new Error(`could not delete: ${left.join(', ')}. Run "stop" again.`);
    rmSync(DIR, { recursive: true, force: true });
    console.log('closed, and the households are deleted');
  },
};

// Node's fetch ignores the network's proxy unless this is set when it starts, and a cloud session
// reaches lower only through that proxy.
if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) {
  const again = spawnSync(process.execPath, process.argv.slice(1), {
    stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' },
  });
  process.exit(again.status ?? 1);
}
if (!commands[command]) {
  console.error('start | do <who> <steps> | shot <who|all> [folder] | stop');
  process.exit(1);
}
await commands[command]().catch((error) => { console.error(error.message); process.exit(1); });
