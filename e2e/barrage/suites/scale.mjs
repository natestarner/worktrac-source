// The scale suites: what 2.4 and 2.5 added, under more people at once than Huddle has today. Routines and
// the copies a start keeps, a family and a class starting together, phones coming back from a gym with no
// signal, a trainer's client list, and the moment a new History format makes every device download
// everything again.
//
// They run on two households registered for the run and deleted after it (lib/households.mjs):
//   the family    Nate with five years of History, Ben and Cal with one, Dee with a routine done 150 times
//   the practice  a trainer with 40 clients: five with a year, the rest with a workout or two
//
// The numbers are judged by lib/limits.mjs. What is checked here is that nothing is lost, doubled or stuck.
import { randomUUID } from 'node:crypto';
import { Device, canon, describeDiff, expectEqual } from '../lib/device.mjs';
import { seed } from '../lib/account.mjs';
import { log, sleep } from '../lib/config.mjs';
import { APP_TIMEOUT, Breaker, downloadKb, median, p95, readLikeTheApp, writeLikeTheOutbox } from '../lib/load.mjs';

const ROUTINE_EXERCISES = ['Barbell Back Squat', 'Barbell Bench Press', 'Barbell Row', 'Barbell Overhead Press',
  'Barbell Deadlift', 'Pull-up', 'Dumbbell Bicep Curl', 'Leg Press'];
const CLIENTS = 40;
const CLIENTS_WITH_A_YEAR = 5;
const PAST_RUNS = 150;
const ZONE = 'zone=America%2FNew_York';

const ms = (x) => (x == null ? '?' : x >= 10000 ? `${(x / 1000).toFixed(1)} s` : `${Math.round(x)} ms`);
const spread = (xs) => [ms(median(xs)), ms(p95(xs)), ms(Math.max(...xs)), String(xs.length)];
const minutesAgo = (n) => new Date(Date.now() - n * 60000).toISOString();

async function timed(api, method, path, body) {
  const r = await api.req(method, path, body);
  if (r.status < 200 || r.status >= 300) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  return r;
}

// Every exercise with four different set targets: what a start has to keep a copy of. Alternatives, circuits
// and tags are ignored by a server from before 2.5.
const CIRCUIT_ROUNDS = [4, 3, 2]; // the exercises in threes, the last circuit holding two
const TAGS = ['Full body', 'HIIT'];
async function routineBody(api, name, { family = false, weight = 45, circuits = false } = {}) {
  const ids = await Promise.all(ROUTINE_EXERCISES.map((n) => api.exerciseId(n)));
  const [first, second] = await Promise.all(['Dumbbell Bench Press', 'Push-up'].map((n) => api.exerciseId(n).catch(() => null)));
  return {
    name, family, routineType: 'standard',
    ...(circuits ? {
      tags: TAGS,
      circuits: CIRCUIT_ROUNDS.map((rounds, i) => ({ name: `Circuit ${i + 1}`, rounds, oneAtATime: i === 0,
        roundRestSeconds: 60, roundRestUntilReady: false, restAfterSeconds: 90, restAfterUntilReady: false })),
    } : {}),
    exercises: ids.map((exerciseId, i) => ({
      exerciseId, ...(circuits ? { circuit: Math.floor(i / 3) } : {}), targetWeight: weight + i * 5, targetReps: 8, targetUnit: 'lb', note: 'Slow on the way down.',
      targetSets: [0, 1, 2, 3].map((n) => ({ targetWeight: weight + i * 5 + n * 5, targetReps: 10 - n, targetUnit: 'lb' })),
      targetSetCount: 4,
      alternatives: [first, second].filter(Boolean).map((id) => ({ exerciseId: id, note: null })),
    })),
  };
}

const runOf = (routine, startedAt, step = null, groupKey = null, key = randomUUID()) =>
  ({ key, routineId: routine.id, routineName: routine.name, startedAt, stepId: step?.id ?? null, groupKey });
const setOf = (exerciseId, clientLoggedAt, routineRun = null, weight = 100, reps = 8) =>
  ({ exerciseId, weight, reps, idempotencyKey: randomUUID(), clientLoggedAt, routineRun });
const start = (api, personId, routineRun) =>
  timed(api, 'POST', `/api/people/${personId}/sessions/live/start`, { startedAt: routineRun.startedAt, routineRun, timeZone: 'America/New_York' });
const logSet = (api, personId, set) => timed(api, 'POST', `/api/people/${personId}/live-sets`, set);
const endWorkout = (api, personId) => api.req('POST', `/api/people/${personId}/sessions/live/end`);
const setCount = (sessions) => sessions.reduce((n, s) => n + s.entries.reduce((m, e) => m + e.sets.length, 0), 0);

// ── the two households ────────────────────────────────────────────────────────────────────────────
export async function setUpHouseholds(households) {
  log('registering the family: five years, one year, one year, and a routine done 150 times');
  const { api: family, ...login } = await households.register('family', 'PLUS', 'Nate');
  const add = async (api, name) => (await api.ok('POST', '/api/people', { name })).id;
  const [ben, cal, dee] = [await add(family, 'Ben'), await add(family, 'Cal'), await add(family, 'Dee')];
  await seed(family);
  await seed(family, { personId: ben, years: 1 });
  await seed(family, { personId: cal, years: 1 });
  const deesRoutine = await family.ok('POST', `/api/people/${dee}/routines`, await routineBody(family, 'Dee: three days a week'));
  for (let i = PAST_RUNS; i > 0; i -= 1) {
    const at = (min) => new Date(Date.now() - i * 56 * 3600000 + min * 60000).toISOString();
    const run = runOf(deesRoutine, at(0));
    for (const n of [0, 1, 2]) {
      const step = deesRoutine.exercises[(i + n) % deesRoutine.exercises.length];
      await logSet(family, dee, setOf(step.exerciseId, at(5 + n * 5), { ...run, stepId: step.id }, 100 + (PAST_RUNS - i) / 5));
    }
    await family.ok('PUT', `/api/people/${dee}/routine-runs/${run.key}/end`, { endedAt: at(25) });
  }
  await endWorkout(family, dee);

  log(`registering the practice: a trainer with ${CLIENTS} clients`);
  const { api: practice } = await households.register('practice', 'PRO', 'Coach');
  const clients = [];
  for (let i = 1; i <= CLIENTS; i += 1) clients.push(await add(practice, `Client ${String(i).padStart(2, '0')}`));
  const bench = await practice.exerciseId('Barbell Bench Press');
  for (const [i, id] of clients.entries()) {
    if (i < CLIENTS_WITH_A_YEAR) { await seed(practice, { personId: id, years: 1 }); continue; }
    for (const n of [0, 1, 2]) await logSet(practice, id, setOf(bench, minutesAgo(60 * 24 * (3 + (i % 9)) - n * 3)));
    await endWorkout(practice, id);
  }
  // ⚠️ Five imports each: the backend's limit for a household in an hour. Another needs another household.
  return { login, family: { api: family, nate: family.personId, ben, cal, dee, deesRoutine }, practice: { api: practice, coach: practice.personId, clients } };
}

// ── routines ──────────────────────────────────────────────────────────────────────────────────────
export async function routines({ report, homes: { family } }) {
  const S = 'api:routines';
  const { api, nate, dee, deesRoutine } = family;
  const rows = [];
  const add = (key, label, xs) => { report.measure(key, median(xs)); rows.push([label, ...spread(xs)]); };

  const made = []; const saves = [];
  for (let i = 1; i <= 30; i += 1) {
    const r = await timed(api, 'POST', `/api/people/${nate}/routines`, await routineBody(api, `Routine ${i}`));
    made.push(r.body); saves.push(r.ms);
  }
  add('routines.save', 'save a routine (8 exercises, 4 set targets each)', saves);
  const lists = [];
  for (let i = 0; i < 10; i += 1) lists.push((await timed(api, 'GET', `/api/people/${nate}/routines`)).ms);
  add('routines.list', 'the list, 30 of those routines', lists);

  const starts = async (which, who = nate) => {
    const out = [];
    for (const routine of which) {
      out.push((await start(api, who, runOf(routine, new Date().toISOString()))).ms);
      await endWorkout(api, who);
    }
    return out;
  };
  add('routines.start', 'start, the first time', await starts(made.slice(0, 10)));
  add('routines.startAgain', 'start again, nothing changed', await starts(made.slice(0, 10)));
  const edited = [];
  for (const routine of made.slice(0, 10)) {
    const body = await routineBody(api, routine.name, { weight: 65 });
    body.exercises = body.exercises.map((e, i) => ({ ...e, id: routine.exercises[i].id }));
    [body.exercises[0], body.exercises[1]] = [body.exercises[1], body.exercises[0]];
    edited.push((await timed(api, 'PUT', `/api/people/${nate}/routines/${routine.id}`, body)).body);
  }
  add('routines.startEdited', 'start after an edit', await starts(edited));

  await circuitRoutines({ report, family, add, starts });

  // A set inside a routine against a plain one, taking turns so both see the same server.
  const routine = made[10];
  const run = runOf(routine, new Date().toISOString());
  await start(api, nate, run);
  const plain = []; const inRoutine = [];
  let session;
  for (let i = 0; i < 16; i += 1) {
    const step = routine.exercises[i % routine.exercises.length];
    const r = await logSet(api, nate, setOf(step.exerciseId, new Date().toISOString(), { ...run, stepId: step.id }));
    session = r.body.session.id;
    inRoutine.push(r.ms);
    plain.push((await logSet(api, nate, setOf(step.exerciseId, new Date().toISOString()))).ms);
  }
  add('routines.set', 'a set inside a routine', inRoutine);
  rows.push(['a plain set', ...spread(plain)]);
  report.measure('routines.setVsPlain', median(inRoutine) / median(plain));

  // After sets come in from the Watch, the phone reads each exercise of the workout again, all at once.
  const reads = [];
  for (let i = 0; i < 5; i += 1) {
    const t0 = performance.now();
    await Promise.all(routine.exercises.map((e) => timed(api, 'GET', `/api/sessions/${session}/sets?exerciseId=${e.exerciseId}`)));
    reads.push(performance.now() - t0);
  }
  add('routines.watchReads', 're-read 8 exercises at once (Watch sets arrived)', reads);
  await endWorkout(api, nate);

  const step = routine.exercises.find((e) => e.alternatives?.length);
  if (!step) report.record(S, 'alternatives', 'skip', 'this server is from before 2.5');
  else {
    const choices = [];
    for (let i = 0; i < 10; i += 1) {
      const exerciseId = i % 2 ? step.exerciseId : step.alternatives[0].exerciseId;
      choices.push((await timed(api, 'PUT', `/api/people/${nate}/routines/${routine.id}/steps/${step.id}/choice`, { exerciseId })).ms);
    }
    add('routines.choice', 'choose an alternative', choices);
  }

  const reports = [];
  let last;
  for (let i = 0; i < 10; i += 1) { last = await timed(api, 'GET', `/api/people/${dee}/routines/${deesRoutine.id}/report`); reports.push(last.ms); }
  add('routines.report', `progress of a routine done ${PAST_RUNS} times`, reports);
  report.record(S, 'every past run is counted once', last.body.timesDone === PAST_RUNS ? 'pass' : 'fail', `${last.body.timesDone} of ${PAST_RUNS}`);
  report.measure('routines.downloadKb', downloadKb(await timed(api, 'GET', `/api/people/${dee}/history`)));

  // A start whose answer was lost is sent again, sometimes while the first is still being worked on.
  const again = runOf(made[11], new Date().toISOString());
  const copies = await Promise.all([1, 2, 3].map(() => writeLikeTheOutbox(api, 'POST', `/api/people/${nate}/sessions/live/start`, { startedAt: again.startedAt, routineRun: again }, new Breaker())));
  const ids = new Set(copies.map((c) => c.body.id));
  report.record(S, 'a start sent three times is one workout', ids.size === 1 ? 'pass' : 'fail', `workouts ${[...ids].join(', ')}`);
  await endWorkout(api, nate);
  report.table('Routines, one person at a time', ['Request', 'median', 'p95', 'max', 'n'], rows);
}

// Another person's 30 routines, each with three circuits and two tags (2.5). The list is read one at a time,
// then by eight phones at once: every read behind it is repeated for each, which is where a list that
// searches more than once shows (it did in 2.5, before it read these by the routines' ids).
async function circuitRoutines({ report, family: { api, ben }, add, starts }) {
  const S = 'api:routines';
  const made = []; const saves = [];
  for (let i = 1; i <= 30; i += 1) {
    const r = await timed(api, 'POST', `/api/people/${ben}/routines`, await routineBody(api, `Circuits ${i}`, { circuits: true }));
    if (!r.body.circuits?.length) { report.record(S, 'circuits', 'skip', 'this server is from before 2.5'); return; }
    made.push(r.body); saves.push(r.ms);
  }
  add('routines.saveCircuits', 'save a routine with 3 circuits and 2 tags', saves);
  const list = () => timed(api, 'GET', `/api/people/${ben}/routines`);
  const lists = []; let last;
  for (let i = 0; i < 10; i += 1) { last = await list(); lists.push(last.ms); }
  add('routines.listCircuits', 'the list, 30 routines with circuits', lists);
  const together = [];
  for (let i = 0; i < 5; i += 1) together.push(...(await Promise.all(Array.from({ length: 8 }, list))).map((r) => r.ms));
  report.measure('routines.listTogether', p95(together));
  report.table('Eight phones reading that list at the same moment, five times', ['Request', 'median', 'p95', 'max', 'n'], [['the list', ...spread(together)]]);

  const wrong = made.filter(({ id }) => {
    const r = last.body.find((x) => x.id === id);
    return !r || r.circuits.map((c) => c.rounds).join() !== CIRCUIT_ROUNDS.join()
      || r.exercises.some((e, i) => e.circuitId !== r.circuits[Math.floor(i / 3)].id) || [...r.tags].sort().join() !== [...TAGS].sort().join();
  });
  report.record(S, 'every routine is listed with its own circuits and tags', wrong.length || last.body.length < made.length ? 'fail' : 'pass',
    wrong.length ? `wrong: ${wrong.slice(0, 5).map((r) => r.name).join(', ')}` : `${made.length} routines, ${last.body.length} listed`);
  add('routines.startCircuits', 'start one with circuits, the first time', await starts(made.slice(0, 10), ben));
}

// ── starts ────────────────────────────────────────────────────────────────────────────────────────
// A family of four and a class of twelve press Start at the same moment, five times over.
export async function startsTogether({ report, homes, breaker }) {
  const S = 'api:starts';
  const { family, practice } = homes;
  const shared = await family.api.ok('POST', `/api/people/${family.nate}/routines`, await routineBody(family.api, 'Family: everyone', { family: true }));
  await shareWithTheClass(homes);
  const lineup = [
    ...[family.nate, family.ben, family.cal, family.dee].map((personId) => ({ api: family.api, personId, routine: shared, group: 'family' })),
    ...homes.classMates.map(({ personId, routine }) => ({ api: practice.api, personId, routine, group: 'class' })),
  ];
  const startMs = []; const setMs = []; const wrong = [];
  for (let round = 0; round < 5; round += 1) {
    const at = new Date().toISOString();
    const keys = { family: randomUUID(), class: randomUUID() };
    await Promise.all(lineup.map(async ({ api, personId, routine, group }) => {
      const run = runOf(routine, at, null, keys[group]);
      const opened = await writeLikeTheOutbox(api, 'POST', `/api/people/${personId}/sessions/live/start`, { startedAt: at, routineRun: run }, breaker);
      startMs.push(opened.ms);
      const step = routine.exercises[round];
      const set = await writeLikeTheOutbox(api, 'POST', `/api/people/${personId}/live-sets`, setOf(step.exerciseId, new Date().toISOString(), { ...run, stepId: step.id }), breaker);
      setMs.push(set.ms);
      if (set.body.session.id !== opened.body.id) wrong.push(`person ${personId}: started ${opened.body.id}, set in ${set.body.session.id}`);
    }));
    await Promise.all(lineup.map(({ api, personId }) => endWorkout(api, personId)));
    await sleep(2000);
  }
  report.measure('starts.start', p95(startMs));
  report.measure('starts.set', p95(setMs));
  report.table('16 people starting a routine at the same moment, five times', ['Request', 'median', 'p95', 'max', 'n'],
    [['start', ...spread(startMs)], ['their first set', ...spread(setMs)]]);
  report.record(S, 'everyone\'s first set is in the workout they started', wrong.length ? 'fail' : 'pass', wrong.length ? wrong.join('; ') : `${startMs.length} starts`);
}

// The trainer's routine, copied to twelve clients in one go: each gets their own.
async function shareWithTheClass(homes) {
  if (homes.classMates) return;
  const { api, coach, clients } = homes.practice;
  const people = clients.slice(CLIENTS_WITH_A_YEAR, CLIENTS_WITH_A_YEAR + 12);
  const routine = await api.ok('POST', `/api/people/${coach}/routines`, await routineBody(api, 'Class: Tuesday'));
  await api.ok('POST', `/api/people/${coach}/routines/${routine.id}/copy`, { targetPersonIds: people, letThemKnow: false });
  homes.classMates = await Promise.all(people.map(async (personId) =>
    ({ personId, routine: (await api.ok('GET', `/api/people/${personId}/routines`)).find((r) => r.name === 'Class: Tuesday') })));
}

// ── offline phones ────────────────────────────────────────────────────────────────────────────────
// Twelve phones come out of a basement gym at the same moment, each with 30 sets waiting. One answer in
// ten is lost, so the phone sends that set again.
export async function offlineBurst({ report, homes, breaker, phones = 12, sets = 30 }) {
  const S = 'api:offline-burst';
  await shareWithTheClass(homes);
  const { api } = homes.practice;
  const before = new Map();
  const devices = new Map();
  for (const { personId } of homes.classMates) {
    const device = new Device(api, `phone-${personId}`, personId);
    await device.sync();
    devices.set(personId, device);
    before.set(personId, setCount(device.flat()));
  }
  const writes = []; const problems = [];
  let replays = 0;
  const t0 = performance.now();
  await Promise.all(homes.classMates.slice(0, phones).map(async ({ personId, routine }) => {
    const run = runOf(routine, minutesAgo(sets + 5));
    const queue = Array.from({ length: sets }, (_, i) => {
      const step = routine.exercises[Math.floor(i / 4) % routine.exercises.length];
      return setOf(step.exerciseId, minutesAgo(sets - i), { ...run, stepId: step.id }, 95 + i);
    });
    let session;
    for (const [i, set] of queue.entries()) {
      const r = await writeLikeTheOutbox(api, 'POST', `/api/people/${personId}/live-sets`, set, breaker);
      writes.push(r.ms);
      session = r.body.session;
      if (i % 10 === 4) {
        const copy = await writeLikeTheOutbox(api, 'POST', `/api/people/${personId}/live-sets`, set, breaker);
        replays += 1;
        if (copy.body.set.id !== r.body.set.id) problems.push(`person ${personId}: a set sent twice was saved twice`);
      }
    }
    const read = await readLikeTheApp(() => devices.get(personId).sync({ retries: 0, request: APP_TIMEOUT, scope: { sessions: [session.id], at: [session.startedAt] } }), breaker);
    if (!read.ok) problems.push(`person ${personId}: History did not refresh (${read.error})`);
  }));
  const drained = performance.now() - t0;
  for (const { personId } of homes.classMates.slice(0, phones)) {
    await endWorkout(api, personId);
    const truth = await api.truth(personId);
    const got = setCount(truth) - before.get(personId);
    if (got !== sets) problems.push(`person ${personId}: ${got} sets saved, ${sets} logged`);
    const device = devices.get(personId);
    await device.sync();
    try { expectEqual(device, truth, 'after coming back online'); } catch (e) { problems.push(e.message); }
  }
  report.measure('offline.write', p95(writes));
  report.measure('offline.drain', drained);
  report.table(`${phones} phones back online together, ${sets} sets each`, ['Request', 'median', 'p95', 'max', 'n'],
    [['a queued set', ...spread(writes)], ['every phone caught up', ms(drained), '', '', '1']]);
  report.record(S, 'every set logged offline is saved exactly once', problems.length ? 'fail' : 'pass',
    problems.length ? problems.slice(0, 5).join('; ') : `${writes.length} sets, ${replays} of them sent twice`);
}

// ── a trainer with 40 clients ─────────────────────────────────────────────────────────────────────
// The client list on its own, then three trainers opening the app at once: the list, and for six people
// what every open asks for (frontend lib/offlineCacheWarm.js).
export async function trainer({ report, homes: { practice }, breaker }) {
  const S = 'api:trainer';
  const { api, clients } = practice;
  const lists = [];
  let list;
  for (let i = 0; i < 10; i += 1) { list = await timed(api, 'GET', `/api/account/roster?${ZONE}`); lists.push(list.ms); }
  report.measure('trainer.roster', median(lists));
  const listed = new Set(list.body.map((r) => r.personId));
  const absent = clients.filter((id) => !listed.has(id));
  report.record(S, 'every client is on the list', absent.length ? 'fail' : 'pass', absent.length ? `missing ${absent}` : `${clients.length} clients`);

  const held = new Map();
  for (const id of clients.slice(0, 6)) { const d = new Device(api, `trainer-${id}`, id); await d.sync(); held.set(id, d); }
  const opens = []; const gaveUp = [];
  const read = async (path) => { const r = await readLikeTheApp(async () => {
    const x = await api.req('GET', path, undefined, APP_TIMEOUT);
    if (x.status !== 200 && x.status !== 204) throw new Error(`${path} -> ${x.status}`);
  }, breaker); if (!r.ok) gaveUp.push(r.error); };
  for (let round = 0; round < 3; round += 1) {
    await Promise.all([0, 1, 2].map(async (t) => {
      await sleep(t * 300);
      const t0 = performance.now();
      await Promise.all([read(`/api/account/roster?${ZONE}`), read('/api/exercises'), read('/api/people'), ...clients.slice(0, 6).flatMap((id) => [
        ...['sessions/live', 'exercises', 'routines', 'history-window'].map((p) => read(`/api/people/${id}/${p}`)),
        readLikeTheApp(() => held.get(id).clone('open').sync({ retries: 0, request: APP_TIMEOUT }), breaker).then((r) => { if (!r.ok) gaveUp.push(r.error); }),
      ])]);
      opens.push(performance.now() - t0);
    }));
    await sleep(1000);
  }
  report.measure('trainer.open', Math.max(...opens));
  report.table('A trainer with 40 clients', ['Request', 'median', 'p95', 'max', 'n'],
    [['the client list', ...spread(lists)], ['opening the app, three trainers at once (33 requests each)', ...spread(opens)]]);
  report.record(S, 'everything a trainer\'s app asks for is answered', gaveUp.length ? 'fail' : 'pass', gaveUp.length ? gaveUp.slice(0, 5).join('; ') : `${opens.length} opens`);
}

// ── every device downloads History again ──────────────────────────────────────────────────────────
// A release that changes History's format leaves every device holding fingerprints from the old one, so its
// next sync brings everything. Two crowds of 40 phones: over a minute, already far busier than real life,
// and within five seconds, as if they had all been waiting. Somebody keeps logging sets throughout.
export async function upgradeWave(ctx) {
  await wave(ctx, { name: 'today', label: '40 phones over a minute', windowMs: 60000, families: 1, years: 9, deadlineMs: 5 * 60000 });
  await sleep(10000);
  await wave(ctx, { name: 'rush', label: '40 phones in five seconds', windowMs: 5000, families: 5, years: 15, deadlineMs: 6 * 60000 });
}

async function wave({ report, homes: { family, practice }, breaker }, { name, label, windowMs, families, years, deadlineMs, phones = 40 }) {
  const S = 'api:upgrade-wave';
  // Whose History each phone holds: a family's phone holds everyone's, the rest one person's.
  const held = async (api, personId) => { const d = new Device(api, `held-${personId}`, personId); await d.sync(); return d; };
  const familyDevices = await Promise.all([family.nate, family.ben, family.cal, family.dee].map((id) => held(family.api, id)));
  const yearDevices = await Promise.all(practice.clients.slice(0, CLIENTS_WITH_A_YEAR).map((id) => held(practice.api, id)));
  const smallDevices = await Promise.all(practice.clients.slice(CLIENTS_WITH_A_YEAR, -1).map((id) => held(practice.api, id)));
  const holds = (i) => (i < families ? familyDevices : [i < families + years ? yearDevices[i % yearDevices.length] : smallDevices[i % smallDevices.length]]);

  const lifter = practice.clients.at(-1);
  const bench = await practice.api.exerciseId('Barbell Bench Press');
  const liftedBefore = setCount(await practice.api.truth(lifter));
  let lifting = true;
  const setMs = [];
  const lift = (async () => {
    while (lifting) { setMs.push((await writeLikeTheOutbox(practice.api, 'POST', `/api/people/${lifter}/live-sets`, setOf(bench, new Date().toISOString()), breaker)).ms); await sleep(1000); }
  })();

  const t0 = performance.now();
  const took = []; const problems = []; const updated = [];
  let gaveUp = 0; let retries = 0;
  const order = Array.from({ length: phones }, (_, i) => (i * 17) % phones); // big and small mixed, the same every run
  const crowd = Promise.all(order.map(async (i, position) => {
    await sleep((position * windowMs) / phones);
    const opened = performance.now();
    const waiting = holds(i).map((d) => d.fromOldFormat(`phone-${i}-person-${d.personId}`));
    let phoneGaveUp = false;
    await Promise.all(waiting.map(async (device) => {
      while (performance.now() - t0 < deadlineMs) {
        const r = await readLikeTheApp(() => device.sync({ retries: 0, request: APP_TIMEOUT }), breaker);
        retries += r.tries - 1;
        if (r.ok) { updated.push(device); return; }
        // The old History stays on screen, and the next open or the five-minute refresh tries again. Sooner
        // here, so the run ends.
        phoneGaveUp = true;
        await sleep(20000);
      }
      problems.push(`${device.name} never finished`);
    }));
    if (phoneGaveUp) gaveUp += 1;
    took.push(performance.now() - opened);
  }));
  try { await crowd; } finally { lifting = false; await lift; }
  const done = performance.now() - t0;
  await endWorkout(practice.api, lifter);

  const lifted = setCount(await practice.api.truth(lifter)) - liftedBefore;
  if (lifted !== setMs.length) problems.push(`the person training logged ${setMs.length} sets, ${lifted} saved`);
  const truths = new Map();
  for (const device of updated) {
    if (!truths.has(device.personId)) truths.set(device.personId, await device.api.truth(device.personId));
    const truth = truths.get(device.personId);
    if (canon(device.flat()) !== canon(truth)) problems.push(`${device.name}: ${describeDiff(device.flat(), truth)}`);
  }
  report.measure(`wave.${name}.giveUps`, gaveUp);
  report.measure(`wave.${name}.done`, done);
  report.measure(`wave.${name}.set`, p95(setMs));
  report.table(`Everyone downloads their History again: ${label} (${families} famil${families === 1 ? 'y' : 'ies'} with five years, ${years} people with one)`,
    ['Measured', 'median', 'p95', 'max', 'n'],
    [['a phone\'s wait', ...spread(took)], ['logging a set meanwhile', ...spread(setMs)], ['last phone done', ms(done), '', '', '1'],
      ['requests tried again', String(retries), '', '', ''], ['phones that gave up at first', String(gaveUp), '', '', '']]);
  report.record(S, `${label}: every phone ends with the right History, no set lost`, problems.length ? 'fail' : 'pass',
    problems.length ? problems.slice(0, 5).join('; ') : `${updated.length} Histories, last one after ${ms(done)}; ${gaveUp} phone(s) gave up at first, ${retries} requests tried again`);
}

export const SCALE_SUITES = {
  'api:routines': routines, 'api:starts': startsTogether, 'api:offline-burst': offlineBurst, 'api:trainer': trainer, 'api:upgrade-wave': upgradeWave,
};
