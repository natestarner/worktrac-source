// Throwaway households for the scale suites: registered at the start of a run, deleted at the end.
//
// They need the test-support key, the same one lower's e2e run uses: it reads the sign-up code and sets a
// plan without a payment. On local it comes from application-local.yml. On lower it is the
// E2E_TEST_SUPPORT_KEY environment variable (.github/workflows/lower-barrage.yml), or BARRAGE_TEST_SUPPORT_KEY
// in ~/.worktrac/barrage.env. Never in the repo.
//
// ⚠️ NOTHING HERE MAY REACH A REAL INBOX. The address must match lower's e2e-noop-recipient-pattern
// (application-lower.yml), which drops every email to it. register() refuses any other.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Api } from './api.mjs';
import { CREDENTIALS_FILE, LOWER, localTestSupportKey, log, readKeyValueFile, sleep } from './config.mjs';

const NOOP_ADDRESS = /^huddle\+e2e-barrage-[a-z0-9-]+@starner\.co$/;
const STATE_FILE = 'households.json';

export function testSupportKey(target) {
  if (target.name === 'local') return localTestSupportKey();
  const key = process.env.E2E_TEST_SUPPORT_KEY || process.env.BARRAGE_TEST_SUPPORT_KEY
    || readKeyValueFile(CREDENTIALS_FILE).BARRAGE_TEST_SUPPORT_KEY;
  if (!key) {
    throw new Error('the scale suites register their own households, which needs lower\'s test-support key: run them from the '
      + `"Lower barrage" GitHub workflow, or put BARRAGE_TEST_SUPPORT_KEY in ${CREDENTIALS_FILE} (never in the repo)`);
  }
  return key;
}

export class Households {
  constructor(target, dir) {
    // Load goes to lower or a local stack and nowhere else, whatever a caller passes.
    if (target.api !== LOWER.api && !/^http:\/\/localhost:\d+$/.test(target.api)) throw new Error(`refusing to load ${target.api}`);
    this.target = target;
    this.key = testSupportKey(target);
    this.file = path.join(dir, STATE_FILE);
    this.made = [];
  }

  // Written before the sign-up is finished, so a killed run can still be cleaned up (--clean-up).
  save() { writeFileSync(this.file, JSON.stringify({ api: this.target.api, target: this.target.name, households: this.made }, null, 1)); }

  async register(label, plan, personName) {
    const email = `huddle+e2e-barrage-${label}-${Date.now()}@starner.co`;
    if (!NOOP_ADDRESS.test(email)) throw new Error(`refusing to register ${email}: it could reach a real inbox`);
    const password = `Barrage-${randomBytes(18).toString('hex')}-1`;
    const anon = new Api(this.target.api, { testSupportKey: this.key });
    this.made.push({ email, password });
    this.save();
    await anon.ok('POST', '/api/auth/register', { accountName: '', email, password, personName });
    const { code } = await anon.ok('GET', `/api/auth/test/pending-code?email=${encodeURIComponent(email)}`);
    await anon.ok('POST', '/api/auth/confirm-email', { email, code });
    await anon.ok('POST', `/api/auth/test/billing-plan?email=${encodeURIComponent(email)}&plan=${plan}`);
    const api = await Api.login(this.target.api, email, password);
    return { email, password, api };
  }

  // Deletes each household outright, with everything in it. Returns how many are left: anything still
  // there goes with lower's own two-week sweep (TestDataRetention).
  async removeAll() {
    let removed = 0;
    const left = [];
    for (const { email, password } of this.made) {
      if (!NOOP_ADDRESS.test(email)) throw new Error(`refusing to delete ${email}`);
      const gone = await removeOne(this.target.api, email, password);
      if (gone) removed += 1; else left.push({ email, password });
    }
    this.made = left;
    this.save();
    return { removed, left: left.map((h) => h.email) };
  }

  static load(dir) {
    const file = path.join(dir, STATE_FILE);
    if (!existsSync(file)) return null;
    const state = JSON.parse(readFileSync(file, 'utf8'));
    const households = new Households({ name: state.target, api: state.api }, dir);
    households.made = state.households;
    return households;
  }
}

async function removeOne(base, email, password) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const api = new Api(base);
    const login = await api.req('POST', '/api/auth/login', { email, password }, { timeoutMs: 90000 });
    if (login.status === 401) return true; // never finished signing up, or already gone
    if (login.status === 200) {
      api.token = login.body.token;
      const r = await api.req('DELETE', '/api/account', { confirmationText: 'DELETE', password }, { timeoutMs: 300000 });
      if (r.status === 204) return true;
      log(`deleting ${email}: ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
    }
    await sleep(5000);
  }
  return false;
}
