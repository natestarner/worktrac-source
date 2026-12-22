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
//   nate+seed-huddle@starner.co Explore's Huddle login (its routines, seedHuddleExplore)
//   Duet loop 3 (privacy), all clients of Riley's private practice:
//   nate+seed-client2@starner.co   Jordan, a second private client with her own exercise
//   nate+seed-removable@starner.co Morgan, in no other household: removing the login deletes it
//                                  (rerunning the seed makes a fresh one)
//   nate+seed-twohouse@starner.co  Taylor, also a member of Pat's household: removing either
//                                  login keeps it
//   nate+seed-invited@starner.co   Quinn, with an invitation waiting from Pat's household:
//                                  removing the login keeps it until that invitation expires
//   nate+seed-assistant@starner.co Alex, Riley's assistant (MANAGER) with a staff-made exercise
//   Round 2:
//   nate+seed-pro2@starner.co      Sky, a Pro trainer whose practice is SHARED (clients see each other)
//   nate+seed-sharedclient@starner.co Drew, Sky's client (sees Eli, who has no login)
//   nate+seed-paused-owner@starner.co a Free household, so its member login is paused
//   nate+seed-paused@starner.co    Pax, that paused member
//   nate+seed-big@starner.co       Plus, ten people (Duet loop 6): Theo has no saved color, Iris has the
//                                  same one as Max, and Max worked out last week but not this week. "Full House
//                                  Circuit" is a timed family routine with targets for the first six
//   nate+seed-bigmember@starner.co Max's member login there
//   Rerun the seed after removing Morgan, Taylor or Quinn to get them back.
//   nate+huddleadmin@starner.co   Admin (local ADMIN_EMAILS default), Free household
//
// Routines (seedNateRoutines, below): twelve on Nate's list covering every case the routine card
// draws (done 12 times, done today, family done together, a 60-character name, one exercise,
// fourteen, all own exercises, timed switched back to standard, done over a year ago); Riley's
// "Client Starter" assigned to Casey; and "Tie Check Press", a never-logged exercise for Pat.
//
// History: imported once, only on the run that just created nate@starner.co. The generated CSV's
// dates are relative to "today", so importing it again on a LATER calendar day would add a second
// batch rather than being the no-op a re-import of an unchanged file is (CsvImportControllerTest's
// "reimportingTheSameFileIntoTheSamePersonAddsNothing" only holds for byte-identical content).
//
// Never fatal to `/run-local`: every failure is a warning on stderr and the script exits 0.

import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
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

const HUDDLE_EMAIL = 'nate+seed-huddle@starner.co';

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
  {
    email: 'nate+seed-plus@starner.co',
    accountName: 'Plus Household',
    personName: 'Pat',
    plan: 'PLUS',
    // Taylor is also Riley's client (one login, two households). Quinn gets an invitation that is
    // left waiting (seedLoginRemoval), for the same address Riley's Quinn signs in with.
    people: [{ name: 'Taylor', memberEmail: 'nate+seed-twohouse@starner.co' }, { name: 'Quinn' }],
  },
  // Explore's Huddle login (Duet loop 2): its own routines are what Explore can show.
  { email: HUDDLE_EMAIL, accountName: 'Huddle', personName: 'Huddle', plan: 'PLUS' },
  {
    email: 'nate+seed-pro@starner.co',
    accountName: "Riley's Training",
    personName: 'Riley',
    plan: 'PRO',
    people: [
      { name: 'Casey', memberEmail: 'nate+seed-client@starner.co' },
      { name: 'Jordan', memberEmail: 'nate+seed-client2@starner.co' },
      { name: 'Morgan', memberEmail: 'nate+seed-removable@starner.co' },
      { name: 'Taylor', memberEmail: 'nate+seed-twohouse@starner.co' },
      { name: 'Quinn', memberEmail: 'nate+seed-invited@starner.co' },
      { name: 'Alex', memberEmail: 'nate+seed-assistant@starner.co' },
    ],
  },
  {
    email: 'nate+seed-pro2@starner.co',
    accountName: "Sky's Studio",
    personName: 'Sky',
    plan: 'PRO',
    people: [{ name: 'Drew', memberEmail: 'nate+seed-sharedclient@starner.co' }, { name: 'Eli' }],
  },
  {
    // Free, so a member login here is paused (member logins are paid-only): the paused screen.
    email: 'nate+seed-paused-owner@starner.co',
    accountName: 'Paused Household',
    personName: 'Paige',
    plan: 'FREE',
    people: [{ name: 'Pax', memberEmail: 'nate+seed-paused@starner.co' }],
  },
  {
    // Duet loop 6: ten people, for a crowded color picker (seedPersonColors sets Theo's and Iris's).
    email: 'nate+seed-big@starner.co',
    accountName: 'Big Household',
    personName: 'Dana',
    plan: 'PLUS',
    people: [
      { name: 'Max', memberEmail: 'nate+seed-bigmember@starner.co' },
      ...['Lily', 'Owen', 'Ava', 'Theo', 'Iris', 'Leo', 'Nora', 'Jack'].map((name) => ({ name })),
    ],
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

  const rows = ['Exercise,Date,Time,Weight,Unit,Reps,Duration (sec),Tags,Favorite,Session Note'];
  // Duet loop 4: every exercise here is a favorite with tags, and some workouts carry a session note
  // (History shows them, and the Log page's favorites grid shows each one's last set).
  const EXTRA = {
    'Barbell Bench Press': 'push;barbell',
    'Back Squat': 'legs;barbell',
    'Pull-Up': 'pull',
    Plank: 'core',
    'Overhead Press': 'push;barbell',
    'Push-Up': 'push',
  };
  const NOTES = ['"Felt strong, pause reps next week"', '"Left shoulder tight; kept it light"', '"New belt, good bracing"'];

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

    const note = (exercise) => (i % 5 === 2 && exercise === 'Barbell Bench Press') || (i % 7 === 3 && exercise === 'Back Squat')
      ? NOTES[i % NOTES.length]
      : '';
    const extra = (exercise) => `,${EXTRA[exercise] ?? ''},${EXTRA[exercise] ? 'yes' : ''},${note(exercise)}`;

    let minute = 0;
    const nextTime = (hour, incr) => {
      const t = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`;
      minute += incr;
      return t;
    };

    minute = 0;
    for (const reps of [8, 6, 5]) {
      rows.push(`Barbell Bench Press,${dateStr},${nextTime(18, 3)},${benchWeight},lb,${reps},${extra('Barbell Bench Press')}`);
    }
    minute = 15;
    for (const reps of [8, 6, 5]) {
      rows.push(`Back Squat,${dateStr},${nextTime(18, 3)},${squatWeight},lb,${reps},${extra('Back Squat')}`);
    }
    minute = 35;
    for (let s = 0; s < 3; s++) {
      rows.push(`Pull-Up,${dateStr},${nextTime(18, 2)},,,${pullupReps},${extra('Pull-Up')}`);
    }
    rows.push(`Plank,${dateStr},18:50:00,,,,${plankSeconds}${extra('Plank')}`);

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
        rows.push(`Overhead Press,${dateStr},${nextTime(19, 3)},${pressWeight},lb,${reps},${extra('Overhead Press')}`);
      }
      const pushupSets = bigDay ? [30, 25, 25, 20] : i === TOTAL - 2 ? [15, 12] : [20, 18, 15];
      minute = 20;
      for (const reps of pushupSets) {
        rows.push(`Push-Up,${dateStr},${nextTime(19, 2)},,,${reps},${extra('Push-Up')}`);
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

// ---------------------------------------------------------------------------------------------
// Routines (Duet's loop 1, the routines list hand-off). Every case a routine card has to draw, on
// Nate's list, plus Riley's program for Casey and a fresh exercise for Pat's PR tie check.
//
// Rerunnable like the rest: a routine whose name is already on the person's list is left alone,
// and its runs are logged only on the run that creates it. Runs are logged the way the app logs
// them -- live sets carrying a routineRun -- with past clientLoggedAt times, which the server
// keeps (a set saved days later into its run is ordinary: WorkoutSessionService#sessionForRoutineSet).
// ---------------------------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const LONG_NAME = 'Saturday Morning Full Body Strength and Conditioning Session'.slice(0, 60);

function uuid() {
  return crypto.randomUUID();
}

// Days back to the most recent Monday before today (7 when today is a Monday).
function daysToLastMonday(now = new Date()) {
  const back = (now.getDay() + 6) % 7;
  return back === 0 ? 7 : back;
}

// A time `days` days ago, at `hour` local. Today's runs are an hour ago, so they are always past.
function at(days, hour = 7) {
  if (days === 0) return new Date(Date.now() - 60 * 60 * 1000);
  const d = new Date(Date.now() - days * DAY_MS);
  d.setHours(hour, 0, 0, 0);
  return d;
}

function catalogFinder(catalog) {
  const byName = new Map(catalog.map((e) => [e.name.toLowerCase(), e]));
  const used = new Set();
  const take = (name) => {
    const e = byName.get(name.toLowerCase());
    if (!e) throw new Error(`library exercise "${name}" not found`);
    used.add(e.id);
    return e;
  };
  // Any pictured library strength exercises not taken yet, for the long routine.
  const more = (n) => {
    const out = catalog.filter((e) => e.imageKey && !used.has(e.id) && e.trackingType !== 'duration').slice(0, n);
    out.forEach((e) => used.add(e.id));
    return out;
  };
  return { take, more };
}

function step(exercise, extra = {}) {
  return { exerciseId: exercise.id, ...extra };
}

async function listRoutines(token, personId) {
  const res = await call('GET', `/api/people/${personId}/routines`, { token });
  if (!res.ok) throw new Error(`Listing routines failed: ${res.status}`);
  return res.body;
}

async function createRoutine(token, personId, body) {
  const res = await call('POST', `/api/people/${personId}/routines`, { token, body });
  if (!res.ok) throw new Error(`Creating "${body.name}" failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

// One run of `routine` for `personId`, started at `startedAt`: one set at each of the first `steps`
// steps (all of them by default), two minutes apart. `groupKey` ties a family run's people together.
async function logRun(token, personId, routine, startedAt, exerciseById, { steps, groupKey = null } = {}) {
  const key = uuid();
  const rows = routine.exercises.slice(0, steps ?? routine.exercises.length);
  for (const [i, row] of rows.entries()) {
    const exercise = exerciseById.get(row.exerciseId);
    const duration = exercise?.trackingType === 'duration';
    const res = await call('POST', `/api/people/${personId}/live-sets`, {
      token,
      body: {
        exerciseId: row.exerciseId,
        weight: duration ? 0 : 95,
        reps: duration ? 0 : 10,
        durationSeconds: duration ? 40 : null,
        idempotencyKey: uuid(),
        clientLoggedAt: new Date(startedAt.getTime() + (i + 1) * 2 * 60 * 1000).toISOString(),
        routineRun: {
          key,
          routineId: routine.id,
          routineName: routine.name,
          startedAt: startedAt.toISOString(),
          stepId: row.id,
          groupKey,
        },
      },
    });
    if (!res.ok) throw new Error(`Logging a set of "${routine.name}" failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const endedAt = new Date(startedAt.getTime() + (rows.length + 2) * 2 * 60 * 1000).toISOString();
  await call('PUT', `/api/people/${personId}/routine-runs/${key}/end`, { token, body: { endedAt } });
  return endedAt;
}

async function seedNateRoutines() {
  const session = await devSession('nate@starner.co');
  if (!session) throw new Error('nate@starner.co is not there');
  const { token } = session;
  const nateId = session.person.id;
  const people = (await call('GET', '/api/people', { token })).body;
  const samId = people.find((p) => p.name === 'Sam')?.id;
  const catalogRes = await call('GET', '/api/exercises', { token });
  if (!catalogRes.ok) throw new Error(`Listing exercises failed: ${catalogRes.status}`);
  let catalog = catalogRes.body;
  const { take, more } = catalogFinder(catalog);

  const existing = new Set((await listRoutines(token, nateId)).map((r) => r.name));

  // Five of Nate's own exercises (no drawings: the card shows their initials).
  const ownNames = ['Sled Push', 'Tire Flip', 'Sandbag Shouldering', 'Keg Carry', 'Prowler Sprint'];
  const own = [];
  for (const name of ownNames) {
    const res = await call('POST', '/api/exercises', { token, body: { name, idempotencyKey: `seed-own-${name}` } });
    if (!res.ok) throw new Error(`Creating ${name} failed: ${res.status}`);
    own.push(res.body);
  }
  catalog = [...catalog, ...own];
  const exerciseById = new Map(catalog.map((e) => [e.id, e]));

  const bench = take('Barbell Bench Press');
  const ohp = take('Overhead Press');
  const pushup = take('Push-Up');
  const squat = take('Back Squat');
  const pullup = take('Pull-Up');
  const plank = take('Plank');
  const extra = more(14);
  const duration = catalog.filter((e) => e.trackingType === 'duration' && e.imageKey).slice(0, 4);

  const timedStep = (e, section, seconds, rest = 0) =>
    step(e, { section, stepMode: seconds ? 'countdown' : 'until_done', durationSeconds: seconds || null, restAfterSeconds: rest || null });

  const plans = [
    {
      name: 'Upper Push',
      body: { name: 'Upper Push', exercises: [bench, ohp, pushup, extra[0], extra[1], extra[2]].map((e) => step(e)) },
      runs: [...Array(12).keys()].map((i) => ({ days: daysToLastMonday() + i * 4 })),
    },
    {
      name: 'Morning Circuit',
      body: {
        name: 'Morning Circuit',
        routineType: 'timed',
        rounds: 3,
        roundRestSeconds: 60,
        exercises: [
          timedStep(duration[0] ?? plank, 'warmup', 120),
          timedStep(pushup, 'main', 40, 20),
          timedStep(squat, 'main', 40, 20),
          timedStep(plank, 'main', 45, 20),
          timedStep(pullup, 'main', 0),
          timedStep(duration[1] ?? plank, 'cooldown', 120),
        ],
      },
      runs: [{ days: 0 }],
      endWorkout: true,
    },
    {
      name: 'Family Legs',
      body: { name: 'Family Legs', family: true, exercises: [squat, extra[3], extra[4], plank].map((e) => step(e)) },
      runs: [{ days: 3, together: true }],
    },
    { name: LONG_NAME, body: { name: LONG_NAME, exercises: [bench, squat, pullup].map((e) => step(e)) }, runs: [] },
    { name: 'Just Planks', body: { name: 'Just Planks', exercises: [step(plank)] }, runs: [{ days: 2 }] },
    {
      name: 'Everything Day',
      body: { name: 'Everything Day', exercises: [bench, ohp, squat, pullup, pushup, ...extra.slice(5, 14)].map((e) => step(e)) },
      runs: [{ days: 9 }],
    },
    { name: 'Strongman Odds', body: { name: 'Strongman Odds', exercises: own.map((e) => step(e)) }, runs: [{ days: 5 }] },
    {
      name: 'Was Timed',
      body: {
        name: 'Was Timed',
        routineType: 'timed',
        rounds: 3,
        exercises: [timedStep(pushup, 'main', 30, 15), timedStep(squat, 'main', 30, 15)],
      },
      thenStandard: true,
      runs: [],
    },
    { name: 'Old Program', body: { name: 'Old Program', exercises: [bench, squat].map((e) => step(e)) }, runs: [{ days: 400 }] },
    { name: 'Pull Day', body: { name: 'Pull Day', exercises: [pullup, extra[5], extra[6]].map((e) => step(e)) }, runs: [{ days: 1 }] },
    {
      name: 'Core Finisher',
      body: {
        name: 'Core Finisher',
        routineType: 'timed',
        exercises: [timedStep(plank, 'main', 45, 15), timedStep(duration[2] ?? plank, 'main', 30, 15), timedStep(pushup, 'main', 0)],
      },
      runs: [{ days: 17 }],
    },
    { name: 'Arms', body: { name: 'Arms', exercises: [extra[7], extra[8]].map((e) => step(e)) }, runs: [{ days: 30 }] },
  ];

  let made = 0;
  for (const plan of plans) {
    if (existing.has(plan.name)) continue;
    const routine = await createRoutine(token, nateId, plan.body);
    if (plan.thenStandard) {
      const back = await call('PUT', `/api/people/${nateId}/routines/${routine.id}`, {
        token,
        body: { ...plan.body, routineType: 'standard', exercises: routine.exercises.map((r) => ({ exerciseId: r.exerciseId, id: r.id, section: r.section, stepMode: r.stepMode, durationSeconds: r.durationSeconds, restAfterSeconds: r.restAfterSeconds })) },
      });
      if (!back.ok) throw new Error(`Switching "${plan.name}" back to standard failed: ${back.status}`);
    }
    // Oldest first, so the newest run is the one "last done" names.
    for (const run of [...plan.runs].sort((a, b) => b.days - a.days)) {
      const startedAt = at(run.days);
      const groupKey = run.together ? uuid() : null;
      const endedAt = await logRun(token, nateId, routine, startedAt, exerciseById, { groupKey });
      if (run.together && samId) await logRun(token, samId, routine, startedAt, exerciseById, { groupKey, steps: 2 });
      if (plan.endWorkout) {
        await call('POST', `/api/people/${nateId}/sessions/live/end`, { token, body: { endedAt } });
      }
    }
    made += 1;
  }
  console.log(`  nate@starner.co routines: ${made} created, ${plans.length - made} already there`);
}

async function seedTrainerRoutine() {
  const session = await devSession('nate+seed-pro@starner.co');
  if (!session) throw new Error('nate+seed-pro@starner.co is not there');
  const { token } = session;
  const rileyId = session.person.id;
  const people = (await call('GET', '/api/people', { token })).body;
  const casey = people.find((p) => p.name === 'Casey');
  if (!casey) throw new Error('Casey is not in Riley\'s practice');
  const caseyList = await listRoutines(token, casey.id);
  if (caseyList.some((r) => r.name === 'Client Starter')) {
    console.log('  nate+seed-pro@starner.co   Client Starter already assigned to Casey');
    return;
  }
  const catalog = (await call('GET', '/api/exercises', { token })).body;
  const { take } = catalogFinder(catalog);
  const mine = (await listRoutines(token, rileyId)).find((r) => r.name === 'Client Starter')
    ?? await createRoutine(token, rileyId, {
      name: 'Client Starter',
      exercises: [take('Barbell Back Squat'), take('Barbell Bench Press'), take('Plank')].map((e) => step(e)),
    });
  const copy = await call('POST', `/api/people/${rileyId}/routines/${mine.id}/copy`, {
    token,
    body: { targetPersonIds: [casey.id] },
  });
  if (!copy.ok) throw new Error(`Assigning Client Starter to Casey failed: ${copy.status}`);
  console.log('  nate+seed-pro@starner.co   Client Starter assigned to Casey');
}

async function seedTieExercise() {
  const session = await devSession('nate+seed-plus@starner.co');
  if (!session) throw new Error('nate+seed-plus@starner.co is not there');
  const res = await call('POST', '/api/exercises', {
    token: session.token,
    body: { name: 'Tie Check Press', idempotencyKey: 'seed-tie-check-press' },
  });
  if (!res.ok) throw new Error(`Creating Tie Check Press failed: ${res.status}`);
  console.log('  nate+seed-plus@starner.co  Tie Check Press ready (never logged)');
}

// ---------------------------------------------------------------------------------------------
// Sharing by link and Explore (Duet's loop 2). Rerunnable like the rest: a routine already on the
// list is reused, sharing is idempotent, and the admin settings are simply set again.
//   - the Huddle login (nate+seed-huddle@starner.co) with three short routines, two shown in
//     Explore and one not, set as this environment's Huddle login on the admin Explore page. Its
//     cover photo waits on Nate's photo: with no /gallery/huddle.webp the plain cover shows.
//   - Pat (Plus): "Pat's Push Day" shared (with Sled Push Intervals, Pat's own exercise) and
//     "Pat's Legs" not.
//   - Fran (Free): her own "Sled Push Intervals", the same name as the one in Pat's shared routine,
//     so adding Pat's link must use Fran's rather than make a second.
//   - Riley: "Riley's Old Link", shared and then stopped, so its link says it isn't active.
// ---------------------------------------------------------------------------------------------

async function ensureRoutine(token, personId, body) {
  const found = (await listRoutines(token, personId)).find((r) => r.name === body.name);
  return found ?? createRoutine(token, personId, body);
}

// Like ensureRoutine, but an existing routine is updated to `body`.
async function ensureRoutineAs(token, personId, body) {
  const found = (await listRoutines(token, personId)).find((r) => r.name === body.name);
  if (!found) return createRoutine(token, personId, body);
  const res = await call('PUT', `/api/people/${personId}/routines/${found.id}`, { token, body });
  if (!res.ok) throw new Error(`Updating "${body.name}" failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

async function ownExercise(token, name, key) {
  const res = await call('POST', '/api/exercises', { token, body: { name, idempotencyKey: key } });
  if (!res.ok) throw new Error(`Creating ${name} failed: ${res.status}`);
  return res.body;
}

async function share(token, personId, routine) {
  const res = await call('POST', `/api/people/${personId}/routines/${routine.id}/share`, { token });
  if (!res.ok) throw new Error(`Sharing "${routine.name}" failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

async function seedHuddleExplore() {
  const session = await devSession(HUDDLE_EMAIL);
  if (!session) throw new Error(`${HUDDLE_EMAIL} is not there`);
  const { token } = session;
  const personId = session.person.id;
  const catalog = (await call('GET', '/api/exercises', { token })).body;
  const { take } = catalogFinder(catalog);
  const shown = [
    await ensureRoutine(token, personId, {
      name: 'Huddle Quick Start',
      exercises: [take('Barbell Back Squat'), take('Barbell Bench Press'), take('Plank')].map((e) => step(e)),
    }),
    // Ten minutes, as its name says: 4 x 2:00 holds with 0:40 between (the last step has no rest).
    // Written on every run, so a database seeded with the old 4-minute version is corrected.
    await ensureRoutineAs(token, personId, {
      name: 'Huddle 10-Minute Core',
      exercises: [take('Plank'), take('Side Plank'), take('Plank'), take('Side Plank')].map((e) =>
        step(e, { stepMode: 'countdown', durationSeconds: 120, restAfterSeconds: 40 })),
      routineType: 'timed',
    }),
  ];
  const hidden = await ensureRoutine(token, personId, {
    name: 'Huddle Mobility',
    exercises: [take('Barbell Deadlift'), take('Barbell Row')].map((e) => step(e)),
  });

  const admin = await devSession('nate+huddleadmin@starner.co');
  if (!admin) throw new Error('nate+huddleadmin@starner.co is not there');
  const login = await call('PUT', '/api/admin/explore/login', { token: admin.token, body: { email: HUDDLE_EMAIL } });
  if (!login.ok) throw new Error(`Setting the Huddle login failed: ${login.status} ${JSON.stringify(login.body)}`);
  for (const [routine, on] of [...shown.map((r) => [r, true]), [hidden, false]]) {
    const res = await call('PUT', `/api/admin/explore/${routine.id}`, { token: admin.token, body: { shown: on } });
    if (!res.ok) throw new Error(`Explore switch for "${routine.name}" failed: ${res.status}`);
  }
  console.log(`  ${HUDDLE_EMAIL.padEnd(30)} Huddle login set; 2 routines in Explore, 1 not`);
}

async function seedSharing() {
  const pat = await devSession('nate+seed-plus@starner.co');
  if (!pat) throw new Error('nate+seed-plus@starner.co is not there');
  const patCatalog = (await call('GET', '/api/exercises', { token: pat.token })).body;
  const patFind = catalogFinder(patCatalog);
  const sled = await ownExercise(pat.token, 'Sled Push Intervals', 'seed-pat-sled-push');
  const push = await ensureRoutine(pat.token, pat.person.id, {
    name: "Pat's Push Day",
    exercises: [step(patFind.take('Barbell Bench Press')), step(sled), step(patFind.take('Push-Up'))],
  });
  await ensureRoutine(pat.token, pat.person.id, {
    name: "Pat's Legs",
    exercises: [patFind.take('Barbell Back Squat'), patFind.take('Barbell Deadlift')].map((e) => step(e)),
  });
  const link = await share(pat.token, pat.person.id, push);
  console.log(`  nate+seed-plus@starner.co  Pat's Push Day shared: ${link.url} (Pat's Legs not)`);

  const fran = await devSession('nate+seed-free@starner.co');
  if (!fran) throw new Error('nate+seed-free@starner.co is not there');
  await ownExercise(fran.token, 'Sled Push Intervals', 'seed-fran-sled-push');
  console.log('  nate+seed-free@starner.co  Fran has her own Sled Push Intervals');

  const riley = await devSession('nate+seed-pro@starner.co');
  if (!riley) throw new Error('nate+seed-pro@starner.co is not there');
  const rileyFind = catalogFinder((await call('GET', '/api/exercises', { token: riley.token })).body);
  if ((await listRoutines(riley.token, riley.person.id)).some((r) => r.name === "Riley's Old Link")) {
    console.log("  nate+seed-pro@starner.co   Riley's Old Link already there, its link stopped");
    return;
  }
  const old = await createRoutine(riley.token, riley.person.id, {
    name: "Riley's Old Link",
    exercises: [rileyFind.take('Barbell Row'), rileyFind.take('Plank')].map((e) => step(e)),
  });
  const oldLink = await share(riley.token, riley.person.id, old);
  const stop = await call('DELETE', `/api/people/${riley.person.id}/routines/${old.id}/share`, { token: riley.token });
  if (!stop.ok) throw new Error(`Stopping Riley's link failed: ${stop.status}`);
  console.log(`  nate+seed-pro@starner.co   Riley's Old Link stopped: ${oldLink.url} (isn't active)`);
}

// ---------------------------------------------------------------------------------------------
// Duet loop 3: privacy fixes and sharing follow-ups.
//   - Casey and Jordan (Riley's private clients) each have their own exercise, so a probe by id
//     from one for the other's is the P1 check (it must be "We couldn't find that exercise").
//   - Quinn's address has an invitation waiting from Pat's household (P3's "kept" case).
//   - Sign-up records 120 days old and 10 days old for a made-up address (P4): the nightly clean-up
//     deletes the first and keeps the second.
//   - Nate's "Cues Circuit", a timed routine with step notes (S1).
//   - Nate's copy of Pat's Push Day from its link, renamed "Pat's Pushes" (S5).
// ---------------------------------------------------------------------------------------------

async function seedPrivateClientExercises() {
  for (const [email, name, key] of [
    ['nate+seed-client@starner.co', "Casey's Rehab Shoulder Raise", 'seed-casey-rehab'],
    ['nate+seed-client2@starner.co', "Jordan's Knee Rehab Step-Up", 'seed-jordan-rehab'],
  ]) {
    const session = await devSession(email);
    if (!session) throw new Error(`${email} is not there`);
    const exercise = await ownExercise(session.token, name, key);
    console.log(`  ${email.padEnd(30)} own exercise "${name}" (id ${exercise.id})`);
  }
}

// Alex is Riley's assistant and adds an exercise (staff-made: every client sees it, "Added by Alex").
// Sky's practice is switched to Shared, so Drew sees Eli and Sky's exercises without a filter.
async function seedStaffAndSharedPractice() {
  const riley = await devSession('nate+seed-pro@starner.co');
  if (!riley) throw new Error('nate+seed-pro@starner.co is not there');
  const alex = (await call('GET', '/api/people', { token: riley.token })).body.find((p) => p.name === 'Alex');
  if (!alex) throw new Error("Alex is not in Riley's practice");
  const role = await call('PUT', `/api/account/logins/${alex.id}/role`, { token: riley.token, body: { role: 'MANAGER' } });
  if (!role.ok) throw new Error(`Making Alex an assistant failed: ${role.status} ${JSON.stringify(role.body)}`);
  const assistant = await devSession('nate+seed-assistant@starner.co');
  if (!assistant) throw new Error('nate+seed-assistant@starner.co is not there');
  await ownExercise(assistant.token, "Alex's Band Pull-Apart", 'seed-alex-band');
  console.log(`  nate+seed-assistant@starner.co Alex is Riley's assistant; own exercise "Alex's Band Pull-Apart"`);

  const sky = await devSession('nate+seed-pro2@starner.co');
  if (!sky) throw new Error('nate+seed-pro2@starner.co is not there');
  const shared = await call('PUT', '/api/account/member-visibility', { token: sky.token, body: { membersSeeEveryone: true } });
  if (!shared.ok) throw new Error(`Sharing Sky's practice failed: ${shared.status} ${JSON.stringify(shared.body)}`);
  await ownExercise(sky.token, "Sky's Studio Circuit Row", 'seed-sky-row');
  const drew = await devSession('nate+seed-sharedclient@starner.co');
  if (!drew) throw new Error('nate+seed-sharedclient@starner.co is not there');
  await ownExercise(drew.token, "Drew's Ankle Mobility", 'seed-drew-ankle');
  console.log("  nate+seed-pro2@starner.co  Sky's Studio is Shared; Drew and Sky each have their own exercise");
}

async function seedLoginRemoval() {
  const pat = await devSession('nate+seed-plus@starner.co');
  if (!pat) throw new Error('nate+seed-plus@starner.co is not there');
  const people = (await call('GET', '/api/people', { token: pat.token })).body;
  const quinn = people.find((p) => p.name === 'Quinn');
  if (!quinn) throw new Error("Quinn is not in Pat's household");
  const logins = await call('GET', '/api/account/logins', { token: pat.token });
  const held = logins.ok && JSON.stringify(logins.body).includes('nate+seed-invited@starner.co');
  if (!held) {
    const res = await call('POST', `/api/account/logins/${quinn.id}/invite`, {
      token: pat.token,
      body: { email: 'nate+seed-invited@starner.co' },
    });
    if (!res.ok) throw new Error(`Inviting Quinn failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  console.log("  nate+seed-plus@starner.co  Quinn's invitation waiting (nate+seed-invited)");
}

function databaseName() {
  const envFile = path.join(REPO_ROOT, '.env.worktree');
  if (existsSync(envFile)) {
    const match = readFileSync(envFile, 'utf8').match(/^WORKTREE_SLUG=(\S+)/m);
    if (match) return `worktrac_${match[1]}`;
  }
  return 'worktrac';
}

// No API writes a sign-up record with a past date, so this goes straight to this worktree's own
// database on the shared container (scripts/db.sh's credentials, local only).
async function seedOldSignUpRecords() {
  const email = 'nate+seed-signup-records@starner.co';
  const sql = `SET NOCOUNT ON;
DELETE FROM registration_events WHERE email = N'${email}';
INSERT INTO registration_events (email, event_type, detail, ip_address, created_at) VALUES
  (N'${email}', N'REGISTER_STARTED', N'seed: 120 days old, the nightly clean-up deletes it', N'192.0.2.10', DATEADD(day, -120, SYSUTCDATETIME())),
  (N'${email}', N'REGISTER_STARTED', N'seed: 10 days old, kept', N'192.0.2.11', DATEADD(day, -10, SYSUTCDATETIME()));`;
  runSql(sql);
  console.log(`  ${email} sign-up records 120 and 10 days old`);
}

// For the few states no request can make. This worktree's own database only.
function runSql(sql) {
  const run = spawnSync('docker', ['exec', 'worktrac-sqlserver', '/opt/mssql-tools18/bin/sqlcmd', '-C',
    '-S', 'localhost', '-U', 'sa', '-P', 'LocalDev123!', '-d', databaseName(), '-b', '-Q', sql],
  { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  if (run.status !== 0) throw new Error(`sqlcmd failed: ${(run.stderr || run.stdout || '').trim()}`);
}

async function seedStepNotesAndRenamedCopy() {
  const nate = await devSession('nate@starner.co');
  if (!nate) throw new Error('nate@starner.co is not there');
  const { take } = catalogFinder((await call('GET', '/api/exercises', { token: nate.token })).body);
  await ensureRoutineAs(nate.token, nate.person.id, {
    name: 'Cues Circuit',
    routineType: 'timed',
    exercises: [
      step(take('Barbell Back Squat'), { stepMode: 'until_done', note: 'Brace before you unrack. Knees track over toes.' }),
      step(take('Push-Up'), { stepMode: 'until_done', restAfterSeconds: 30, note: 'Elbows at 45 degrees.\nFull lockout at the top.' }),
      step(take('Plank'), { stepMode: 'countdown', durationSeconds: 45, note: 'Squeeze glutes; no sagging hips.' }),
    ],
  });
  console.log('  nate@starner.co            Cues Circuit has step notes');

  const pat = await devSession('nate+seed-plus@starner.co');
  if (!pat) throw new Error('nate+seed-plus@starner.co is not there');
  const push = (await listRoutines(pat.token, pat.person.id)).find((r) => r.name === "Pat's Push Day");
  const code = push?.shareCode;
  if (!code) throw new Error("Pat's Push Day isn't shared (run the sharing seed first)");
  const added = await call('POST', `/api/shared/${code}/add`, { token: nate.token, body: { personId: nate.person.id } });
  if (!added.ok) throw new Error(`Adding Pat's Push Day failed: ${added.status} ${JSON.stringify(added.body)}`);
  const copy = (await listRoutines(nate.token, nate.person.id)).find((r) => r.id === (added.body.routine?.id ?? added.body.id));
  if (!copy) throw new Error("Nate's copy of Pat's Push Day isn't on his list");
  if (copy.name !== "Pat's Pushes") {
    const body = {
      name: "Pat's Pushes",
      exercises: copy.exercises.map((e) => ({ id: e.id, exerciseId: e.exerciseId })),
    };
    const res = await call('PUT', `/api/people/${nate.person.id}/routines/${copy.id}`, { token: nate.token, body });
    if (!res.ok) throw new Error(`Renaming the copy failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  console.log(`  nate@starner.co            Pat's Push Day added from its link and renamed "Pat's Pushes"`);
}

// Duet loop 4 (near-term design): Nate's six history exercises as favorites with tags (also set by
// the import on a fresh database; here so a rerun on an older one gets them), a family TIMED routine
// with an Until done step and a long-named exercise with a long step note, and Morning Circuit
// shared by link. All rerunnable: favorite and tags are PUTs, the routine is ensureRoutineAs, and
// sharing a shared routine returns the same link.
const LONG_EXERCISE = 'Single-Arm Landmine Rotational Press to Overhead Reach with Pause';
// The longest a step note may be is 200 characters (the server's limit); this one is close to it.
const LONG_NOTE =
  'Feet a little wider than your hips. Rotate through your hips, not your lower back, press up and ' +
  'across, and pause a full second at the top. Lower slowly; switch arms halfway.';

async function seedNearTermDesign() {
  const nate = await devSession('nate@starner.co');
  if (!nate) throw new Error('nate@starner.co is not there');
  const { token } = nate;
  const nateId = nate.person.id;
  const catalog = (await call('GET', '/api/exercises', { token })).body;
  const { take } = catalogFinder(catalog);

  const TAGS = {
    'Barbell Bench Press': ['push', 'barbell'],
    'Back Squat': ['legs', 'barbell'],
    'Pull-Up': ['pull'],
    Plank: ['core'],
    'Overhead Press': ['push', 'barbell'],
    'Push-Up': ['push'],
  };
  for (const [name, tags] of Object.entries(TAGS)) {
    const e = take(name);
    const fav = await call('PUT', `/api/people/${nateId}/exercises/${e.id}/favorite`, { token });
    if (!fav.ok) throw new Error(`Favoriting ${name} failed: ${fav.status}`);
    const tagged = await call('PUT', `/api/people/${nateId}/exercises/${e.id}/tags`, { token, body: { tags } });
    if (!tagged.ok) throw new Error(`Tagging ${name} failed: ${tagged.status}`);
  }

  const long = await ownExercise(token, LONG_EXERCISE, 'seed-long-landmine');
  await ensureRoutineAs(token, nateId, {
    name: 'Family Timed Night',
    family: true,
    routineType: 'timed',
    rounds: 2,
    roundRestSeconds: 45,
    exercises: [
      step(take('Push-Up'), { section: 'warmup', stepMode: 'countdown', durationSeconds: 60 }),
      step(long, { section: 'main', stepMode: 'countdown', durationSeconds: 40, restAfterSeconds: 20, note: LONG_NOTE }),
      step(take('Back Squat'), { section: 'main', stepMode: 'until_done', restAfterSeconds: 30 }),
      step(take('Plank'), { section: 'main', stepMode: 'countdown', durationSeconds: 45 }),
      step(take('Pull-Up'), { section: 'cooldown', stepMode: 'until_done' }),
    ],
  });
  console.log('  nate@starner.co            Family Timed Night (family, timed, Until done, long name + note); 6 favorites tagged');

  const circuit = (await listRoutines(token, nateId)).find((r) => r.name === 'Morning Circuit');
  if (!circuit) throw new Error('Morning Circuit is not on Nate\'s list');
  const link = await share(token, nateId, circuit);
  console.log(`  nate@starner.co            Morning Circuit shared: /r/${link.code ?? String(link.url).split('/r/')[1]}`);
}

// Duet loop 6: the color cases, last week's workouts with none this week, and a timed step with a note
// AND a target. A rerun puts all of it back.
async function seedPersonColors() {
  const dana = await devSession('nate+seed-big@starner.co');
  if (!dana) throw new Error('nate+seed-big@starner.co is not there');
  const { token } = dana;
  const people = (await call('GET', '/api/people', { token })).body;
  const id = (name) => people.find((p) => p.name === name).id;

  const same = await call('PUT', `/api/people/${id('Iris')}/color`, { token, body: { color: people.find((p) => p.name === 'Max').color } });
  if (!same.ok) throw new Error(`Setting Iris's color failed: ${same.status}`);
  // What the version before colors leaves behind when it adds someone mid-deploy.
  runSql(`UPDATE people SET color = NULL WHERE id = ${Number(id('Theo'))}`);

  // Last week by the app's own week (it starts on Monday), whatever day this runs. Importing the same
  // rows again adds nothing; a later week adds that week's.
  const day = (weekday) => {
    const d = new Date();
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 + weekday);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  };
  const rows = [0, 2, 4].flatMap((weekday, i) =>
    [10, 8, 8].map((reps, set) => `Barbell Bench Press,${day(weekday)},17:0${set * 3}:00,${95 + i * 5},lb,${reps},`));
  const imported = await call('POST', `/api/people/${id('Max')}/import`, {
    token,
    body: { csv: `Exercise,Date,Time,Weight,Unit,Reps,Duration (sec)\n${rows.join('\n')}\n`, filename: 'seed-last-week.csv' },
  });
  if (!imported.ok) throw new Error(`Importing Max's last week failed: ${imported.status}`);
  console.log('  nate+seed-big@starner.co   ten people; Theo has no saved color, Iris shares Max\'s, Max trained last week only');

  // A timed step with a long name, then a Done step with targets, then one with a note as well.
  const long = await ownExercise(token, LONG_EXERCISE, 'seed-big-long-landmine');
  const { take: takeBig } = catalogFinder((await call('GET', '/api/exercises', { token })).body);
  await ensureRoutineAs(token, dana.person.id, {
    name: 'Full House Circuit',
    family: true,
    routineType: 'timed',
    exercises: [
      step(long, { section: 'main', stepMode: 'countdown', durationSeconds: 60 }),
      step(takeBig('Barbell Back Squat'), { section: 'main', stepMode: 'until_done', restAfterSeconds: 60 }),
      step(takeBig('Barbell Bench Press'), { section: 'main', stepMode: 'until_done', note: LONG_NOTE }),
    ],
  });
  const house = (await listRoutines(token, dana.person.id)).find((x) => x.name === 'Full House Circuit');
  for (const [name, weight] of [['Dana', 135], ['Max', 187.5], ['Lily', 95], ['Owen', 225], ['Ava', 102.5], ['Theo', 65]]) {
    const saved = await call('PUT', `/api/people/${id(name)}/routines/${house.id}/targets`, {
      token,
      body: { targets: house.exercises.slice(1).map((e) => ({ stepId: e.id, targetWeight: weight, targetReps: 10, targetUnit: 'lb' })) },
    });
    if (!saved.ok) throw new Error(`Setting ${name}'s targets failed: ${saved.status}`);
  }
  console.log('  nate+seed-big@starner.co   Full House Circuit (family, timed, targets for six)');

  const nate = await devSession('nate@starner.co');
  if (!nate) throw new Error('nate@starner.co is not there');
  const { take } = catalogFinder((await call('GET', '/api/exercises', { token: nate.token })).body);
  await ensureRoutineAs(nate.token, nate.person.id, {
    name: 'Note and Target Circuit',
    family: true,
    routineType: 'timed',
    exercises: [
      step(take('Plank'), { section: 'warmup', stepMode: 'countdown', durationSeconds: 120 }),
      step(take('Barbell Bench Press'), {
        section: 'main', stepMode: 'until_done', targetSets: 1, targetReps: 10, targetWeight: 135,
        note: 'Keep elbows tucked at forty-five degrees and drive your feet down',
      }),
      step(take('Plank'), { section: 'main', stepMode: 'countdown', durationSeconds: 45 }),
    ],
  });
  console.log('  nate@starner.co            Note and Target Circuit (family, timed, a note and a target on one step)');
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
  for (const [label, seed] of [
    ['routines', seedNateRoutines],
    ['trainer routine', seedTrainerRoutine],
    ['PR tie exercise', seedTieExercise],
    ['Explore', seedHuddleExplore],
    ['sharing', seedSharing],
    ['private clients\' exercises', seedPrivateClientExercises],
    ['login removal', seedLoginRemoval],
    ['staff and a shared practice', seedStaffAndSharedPractice],
    ['sign-up records', seedOldSignUpRecords],
    ['step notes and renamed copy', seedStepNotesAndRenamedCopy],
    ['near-term design', seedNearTermDesign],
    ['person colors', seedPersonColors],
  ]) {
    try {
      await seed();
    } catch (err) {
      failures += 1;
      console.warn(`  ${label}: ${err.message}`);
    }
  }
  console.log(failures === 0
    ? '  Ready. Sign in with one click at /dev-login (passwords for the seeded logins are in this script).'
    : `  Finished with ${failures} problem(s) above; rerun to retry.`);
}

main().catch((err) => {
  console.warn(`seed-local-account.mjs: skipping seed data -- ${err.message}`);
});
