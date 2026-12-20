#!/usr/bin/env node
// Seeds THIS worktree's local backend with the standing test accounts, so local testing (and
// Duet's rounds, through /dev-login) never starts from a blank slate. Run by `/run-local` after
// both servers answer healthy, and safe to run again at any time.
//
// RERUNNABLE: every step checks before it acts. An account that exists is reused, a person who
// exists is kept, a member login that exists is left alone (the test route answers 409), and the
// plan is simply set again. So rerunning restores the set after a test changed a plan, removed a
// person, or an admin "delete test data" wiped them.
//
// LOCAL ONLY, twice over:
//   - it talks to http://localhost:<this worktree's backend port> and nothing else;
//   - it refuses to run unless /api/dev/login answers, which exists only under the backend's
//     `local` Spring profile (devlogin/DevLoginController). Lower's test-support routes are not
//     enough to satisfy it, so pointing it at anything but a local profile stops it at step one.
//
// Signs in through that same dev-login route rather than with passwords, so an account that was
// registered earlier with a different password is still reused rather than tripping a 409.
//
// Accounts (all addresses match application-local.yml's dev-login pattern, and the nate+seed-
// ones match its email no-op pattern, so registering them sends no mail). Never huddle+...: the
// e2e suite's cleanup (TestDataCleanupService, after every local run) deletes every household
// owned by huddle+%@starner.co, so seeds there vanish on the next e2e run.
//
//   nate@starner.co               Plus household: Nate (owner, ~8 weeks of history),
//                                 Ben (MEMBER login), Sam (no login -- a kid)
//   nate+seed-member@starner.co Ben's member login in Nate's household
//   nate+seed-free@starner.co   Free, one person
//   nate+seed-plus@starner.co   Plus, one person
//   nate+seed-pro@starner.co    Pro trainer (Riley), with client Casey (private by default on Pro)
//   nate+seed-client@starner.co Casey's client login in Riley's practice
//   nate+huddleadmin@starner.co   Admin (local ADMIN_EMAILS default), Free household
//
// History: imported once, only on the run that just created nate@starner.co. The generated CSV's
// dates are relative to "today", so importing it again on a LATER calendar day would add a second
// batch rather than being the no-op a re-import of an unchanged file is (CsvImportControllerTest's
// "reimportingTheSameFileIntoTheSamePersonAddsNothing" only holds for byte-identical content).
//
// Never fatal to `/run-local`: every failure is a warning on stderr and the script exits 0.

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(SCRIPT_DIR, '..');

// Local-only, never leaves this machine. Meets the 8-char minimum exactly. Every seeded login uses
// it, for the occasional test that needs the real password form rather than /dev-login -- except
// the admin, below.
const PASSWORD = 'password';
// The admin's password is NOT ours to choose: e2e/tests/admin-table-prefs.spec.ts and
// e2e/tests/support/globalTeardown.ts sign in as this same address with this password (and register
// it if it is missing). Seeding it with PASSWORD made both fail, so the seed uses theirs and puts it
// back if an earlier seed set the old one.
const ADMIN_PASSWORD = 'password123';
// Matches application-local.yml's committed default. A committed placeholder is safe here for the
// same reason jwt.secret and test-support-key are: it only gates a route that doesn't exist
// outside local/lower, on a server nothing external can reach.
const TEST_KEY = process.env.E2E_TEST_SUPPORT_KEY || 'local-dev-only-e2e-test-key-do-not-use-elsewhere';

const HOUSEHOLDS = [
  {
    email: 'nate@starner.co',
    accountName: "Nate's Household",
    personName: 'Nate',
    plan: 'PLUS',
    history: true,
    people: [
      { name: 'Ben', memberEmail: 'nate+seed-member@starner.co' },
      { name: 'Sam' },
    ],
  },
  { email: 'nate+seed-free@starner.co', accountName: 'Free Household', personName: 'Fran', plan: 'FREE' },
  { email: 'nate+seed-plus@starner.co', accountName: 'Plus Household', personName: 'Pat', plan: 'PLUS' },
  {
    email: 'nate+seed-pro@starner.co',
    accountName: "Riley's Training",
    personName: 'Riley',
    plan: 'PRO',
    people: [{ name: 'Casey', memberEmail: 'nate+seed-client@starner.co' }],
  },
  {
    email: 'nate+huddleadmin@starner.co',
    accountName: 'Admin Household',
    personName: 'Admin',
    plan: 'FREE',
    password: ADMIN_PASSWORD,
  },
];

function backendPort() {
  const envFile = path.join(REPO_ROOT, '.env.worktree');
  if (existsSync(envFile)) {
    const match = readFileSync(envFile, 'utf8').match(/^BACKEND_PORT=(\d+)/m);
    if (match) return match[1];
  }
  // No .env.worktree means the primary `main` checkout (worktree-env.sh never writes one there).
  return '8080';
}

const BASE = `http://localhost:${backendPort()}`;

async function json(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

async function call(method, route, { body, token, testKey } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (testKey) headers['X-E2E-Test-Key'] = TEST_KEY;
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, ok: response.ok, body: await json(response) };
}

async function requireLocalProfile() {
  const res = await call('GET', '/api/dev/login/accounts');
  if (res.status === 404) {
    throw new Error(`${BASE} has no /api/dev/login -- not the local profile. Refusing to seed.`);
  }
  if (!res.ok) throw new Error(`dev-login check failed: ${res.status}`);
}

// A session token for an existing login, or null if the address is not registered.
async function devSession(email) {
  const res = await call('POST', '/api/dev/login', { body: { email } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`dev sign-in as ${email} failed: ${res.status}`);
  if (res.body.token) return res.body;
  // Two or more households: take the first, which is the one this script created.
  const session = await call('POST', '/api/auth/session', {
    body: { accountId: res.body.accounts[0].accountId ?? res.body.accounts[0].id },
    token: res.body.selectionToken,
  });
  if (!session.ok) throw new Error(`choosing a household for ${email} failed: ${session.status}`);
  return session.body;
}

async function fetchPendingCode(email) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const res = await call('GET', `/api/auth/test/pending-code?email=${encodeURIComponent(email)}`, { testKey: true });
    if (res.ok && res.body?.code) return res.body.code;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`No pending confirmation code appeared for ${email}`);
}

async function register({ email, accountName, personName, password = PASSWORD }) {
  const res = await call('POST', '/api/auth/register', {
    body: { accountName, email, password, personName },
  });
  if (!res.ok) throw new Error(`Registering ${email} failed: ${res.status} ${JSON.stringify(res.body)}`);
  const code = await fetchPendingCode(email);
  const confirm = await call('POST', '/api/auth/confirm-email', { body: { email, code } });
  if (!confirm.ok) throw new Error(`Confirming ${email} failed: ${confirm.status}`);
}

// The login's password is the one this script names for it. Fixes one an earlier seed set to the
// shared PASSWORD (only the admin's differs). Any other password is somebody's choice: left alone.
async function ensurePassword(email, password) {
  if (password === PASSWORD) return;
  const ok = await call('POST', '/api/auth/login', { body: { email, password } });
  if (ok.ok) return;
  const old = await call('POST', '/api/auth/login', { body: { email, password: PASSWORD } });
  if (!old.ok || !old.body?.token) {
    console.warn(`  ${email}: password is neither the seed's nor the old seed's; left as it is`);
    return;
  }
  const changed = await call('POST', '/api/user/password', {
    token: old.body.token,
    body: { currentPassword: PASSWORD, newPassword: password },
  });
  if (!changed.ok) throw new Error(`Resetting ${email}'s seed password failed: ${changed.status}`);
}

async function setPlan(email, plan) {
  const res = await call('POST',
    `/api/auth/test/billing-plan?email=${encodeURIComponent(email)}&plan=${plan}`, { testKey: true });
  if (!res.ok) throw new Error(`Setting ${plan} on ${email} failed: ${res.status}`);
}

async function ensurePerson(token, name) {
  const list = await call('GET', '/api/people', { token });
  if (!list.ok) throw new Error(`Listing people failed: ${list.status}`);
  const existing = list.body.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (existing) return false;
  const created = await call('POST', '/api/people', { token, body: { name } });
  if (!created.ok) throw new Error(`Adding ${name} failed: ${created.status} ${JSON.stringify(created.body)}`);
  return true;
}

async function ensureMemberLogin(ownerEmail, personName, memberEmail) {
  const query = new URLSearchParams({ ownerEmail, personName, memberEmail, password: PASSWORD });
  const res = await call('POST', `/api/auth/test/member?${query}`, { testKey: true });
  // 409: this person already holds a login -- exactly the state we want.
  if (!res.ok && res.status !== 409) throw new Error(`Member login ${memberEmail} failed: ${res.status}`);
}

// 8 weeks, 3 sessions/week, most recent session dated today -- so whatever screen you open shows
// something recent rather than a wall of "3 months ago". Weight/reps/hold time all progress
// session over session so Trends has a real line to draw, not a flat one -- except Overhead Press
// and Push-Up, whose biggest workout is deliberately in the past (see the bottom of the loop).
function buildHistoryCsv() {
  const WEEKS = 8;
  const SESSIONS_PER_WEEK = 3;
  const TOTAL = WEEKS * SESSIONS_PER_WEEK;
  const today = new Date();

  const rows = ['Exercise,Date,Time,Weight,Unit,Reps,Duration (sec)'];

  for (let i = 0; i < TOTAL; i++) {
    // i=0 is the OLDEST session (most days ago); i=TOTAL-1 lands on today.
    const daysAgo = (TOTAL - 1 - i) * 2; // every other day, 46 days of span across 24 sessions.
    const date = new Date(today);
    date.setDate(date.getDate() - daysAgo);
    const dateStr = date.toISOString().slice(0, 10);

    const benchWeight = 135 + i * 2.5;
    const squatWeight = 185 + i * 5;
    const pullupReps = 5 + Math.floor(i / 4);
    const plankSeconds = 30 + i * 3;

    let minute = 0;
    const nextTime = (hour, incr) => {
      const t = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`;
      minute += incr;
      return t;
    };

    minute = 0;
    for (const reps of [8, 6, 5]) {
      rows.push(`Barbell Bench Press,${dateStr},${nextTime(18, 3)},${benchWeight},lb,${reps},`);
    }
    minute = 15;
    for (const reps of [8, 6, 5]) {
      rows.push(`Back Squat,${dateStr},${nextTime(18, 3)},${squatWeight},lb,${reps},`);
    }
    minute = 35;
    for (let s = 0; s < 3; s++) {
      rows.push(`Pull-Up,${dateStr},${nextTime(18, 2)},,,${pullupReps},`);
    }
    rows.push(`Plank,${dateStr},18:50:00,,,,${plankSeconds}`);

    // Two exercises whose biggest day was NOT the last one, every other session. Everything above
    // only ever goes up, so its last session is always its best-volume session too -- which leaves
    // the Log screen's "Last time" card with nothing to switch to. These give it something: a big
    // volume day a couple of weeks back (session 16), lighter sessions since, the most recent one
    // lighter still. One loaded (pounds) and one bodyweight (total reps).
    if (i % 2 === 0) {
      const bigDay = i === 16;
      const pressSets = bigDay ? [10, 10, 10, 10, 8] : [8, 8, 6];
      const pressWeight = i === TOTAL - 2 ? 85 : 95 + Math.floor(i / 8) * 5;
      minute = 0;
      for (const reps of pressSets) {
        rows.push(`Overhead Press,${dateStr},${nextTime(19, 3)},${pressWeight},lb,${reps},`);
      }
      const pushupSets = bigDay ? [30, 25, 25, 20] : i === TOTAL - 2 ? [15, 12] : [20, 18, 15];
      minute = 20;
      for (const reps of pushupSets) {
        rows.push(`Push-Up,${dateStr},${nextTime(19, 2)},,,${reps},`);
      }
    }
  }

  return rows.join('\n') + '\n';
}

async function importHistory(token, personId) {
  const res = await call('POST', `/api/people/${personId}/import`, {
    token,
    body: { csv: buildHistoryCsv(), filename: 'seed-history.csv' },
  });
  if (!res.ok) throw new Error(`Import failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

async function seedHousehold(household) {
  let session = await devSession(household.email);
  const created = !session;
  if (created) {
    await register(household);
    session = await devSession(household.email);
    if (!session) throw new Error(`${household.email} registered but dev sign-in cannot find it`);
  }

  await ensurePassword(household.email, household.password ?? PASSWORD);

  // Plan before people: member logins are paid-only, and a Pro client takes a seat.
  await setPlan(household.email, household.plan);

  for (const person of household.people ?? []) {
    await ensurePerson(session.token, person.name);
    if (person.memberEmail) await ensureMemberLogin(household.email, person.name, person.memberEmail);
  }

  let note = created ? 'created' : 'already there';
  if (created && household.history) {
    const result = await importHistory(session.token, session.person.id);
    note += `, imported ${result.setCount} sets across ${result.sessionCount} workouts`;
  }
  console.log(`  ${household.email.padEnd(30)} ${household.plan.padEnd(4)} ${note}`);
}

async function main() {
  console.log(`Seeding local test accounts on ${BASE}...`);
  await requireLocalProfile();

  let failures = 0;
  for (const household of HOUSEHOLDS) {
    try {
      await seedHousehold(household);
    } catch (err) {
      failures += 1;
      console.warn(`  ${household.email}: ${err.message}`);
    }
  }
  console.log(failures === 0
    ? '  Ready. Sign in with one click at /dev-login (passwords for the seeded logins are in this script).'
    : `  Finished with ${failures} problem(s) above; rerun to retry.`);
}

main().catch((err) => {
  console.warn(`seed-local-account.mjs: skipping seed data -- ${err.message}`);
});
