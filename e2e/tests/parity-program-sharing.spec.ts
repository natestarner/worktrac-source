import { expect, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { forEachConnectivityMode } from './support/parity';
import { call, householdWithProgram, programOnLog, signedIn, type SeededProgram } from './support/programs';

// Sharing a program by link, starting one, and its creator's updates: a shared routine's two parity specs, for a
// program. Share, Start and Update are online-only writes (useGatedMutation), so they happen connected. What must
// hold in every mode is what comes before: a shared program opened once reads again, every workout in it opens,
// and what a creator changed is there to read.

const NAME = 'Zorp Strong';
const ROUTINES = { 'Push Day': ['Barbell Bench Press'], 'Leg Day': ['Barbell Back Squat'], 'Pull Day': ['Barbell Row'] };
const LINE = `Pat updated ${NAME}. See what changed`;

interface Shared {
  code: string;
}

// Fran on this page, and Pat's program, two weeks done twice, shared from another device.
async function patShares(page: Page, request: Parameters<typeof signedIn>[1]): Promise<{ pat: SeededProgram; code: string }> {
  const email = await registerHousehold(page, request, 'Fran');
  await setEarlyAccess(request, email, 'programs');
  await page.reload();
  const device = await page.context().browser()!.newContext({ baseURL: new URL(page.url()).origin });
  const sharer = await device.newPage();
  const pat = await householdWithProgram(sharer, request, 'Pat', {
    name: NAME,
    routines: ROUTINES,
    weeks: [['Push Day', 'Leg Day'], ['Leg Day', 'Push Day']],
    timesAround: 2,
    started: false,
  });
  await sharer.goto(`/app/routines/program/${pat.programId}`);
  await sharer.getByRole('button', { name: `More: ${NAME}` }).click();
  await sharer.getByRole('dialog').getByRole('button', { name: /^Share/ }).click();
  const sheet = sharer.getByRole('dialog', { name: `Share ${NAME}` });
  const link = sheet.getByLabel('Program link');
  await expect(link).toHaveText(/\/p\/[A-Za-z0-9]{10}$/);
  await expect(sheet.getByRole('region', { name: 'What the link shows' })).toContainText('Leg Day');
  const code = (await link.textContent())!.trim().slice(-10);
  await device.close();
  return { pat, code };
}

async function openInApp(page: Page, path: string) {
  await page.evaluate((to) => {
    window.history.pushState({}, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

const START_OFFLINE = 'Starting a program needs a connection.';

forEachConnectivityMode<Shared>('a shared program opened once reads the same in every mode, and Start makes one copy', {
  async setup(page, request) {
    const { code } = await patShares(page, request);
    await page.goto(`/p/${code}`);
    await expect(page).toHaveURL(new RegExp(`/app/shared/program/${code}$`));
    await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
    return { code };
  },

  async navigate(page, { code }) {
    await openInApp(page, `/app/shared/program/${code}`);
  },

  async act(page) {
    // A workout opens to look at, and Back is the program again.
    await page.getByRole('button', { name: /Leg Day/ }).first().click();
    await expect(page.getByRole('heading', { name: 'Leg Day' })).toBeVisible();
    await expect(page.getByText('Barbell Back Squat', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: `← ${NAME}` }).click();
  },

  // Mode-independent: this IS the parity claim.
  async assert(page, _state, { mode }) {
    await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
    await expect(page.getByText('Shared by Pat', { exact: true })).toBeVisible();
    await expect(page.getByText(/4\sweeks/)).toBeVisible();
    await expect(page.getByText("This link isn't active")).toHaveCount(0);
    // Off only where the app knows it is offline (useOnlineStatus: never lie-fi), and it says why.
    const offline = mode === 'hard-offline' || mode === 'pinned-offline';
    const start = page.getByRole('button', { name: 'Start this program' });
    await expect(start).toBeVisible();
    if (offline) {
      await start.click({ force: true }); // aria-disabled, so it can say why
      await expect(page.getByText(START_OFFLINE, { exact: true })).toBeVisible();
    }
  },

  async afterReconnect(page, { code }) {
    const start = page.getByRole('button', { name: 'Start this program' });
    await expect(start).not.toHaveAttribute('aria-disabled', 'true', { timeout: 15000 });
    await start.click();
    await page.getByRole('dialog', { name: `Start ${NAME}` }).getByRole('button', { name: 'Start program' }).click();
    await expect(page).toHaveURL(/\/app\/routines\/program\/\d+$/, { timeout: 15000 });
    await expect(page.getByText('0 of 8 done')).toBeVisible();
    const copyUrl = page.url();

    await openInApp(page, `/app/shared/program/${code}`);
    await expect(page.getByText('In your programs.', { exact: true })).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page).toHaveURL(copyUrl);

    await page.getByRole('link', { name: 'Log' }).click();
    await expect(programOnLog(page, NAME)).toContainText('Push Day');
  },
});

forEachConnectivityMode<{ programUrl: string }>("a program's changes read the same in every mode, and Update takes them once", {
  async setup(page, request) {
    const { pat, code } = await patShares(page, request);
    // Fran adds it and has done the first workout.
    const fran = await signedIn(page, request);
    const [{ id: personId }] = await call(request, fran, 'get', '/api/people');
    const { program } = await call(request, fran, 'post', `/api/shared-programs/${code}/add`, { personId });
    await call(request, fran, 'post', `/api/people/${personId}/programs/${program.id}/start`, {});
    const [first] = program.workouts;
    await call(request, fran, 'post', `/api/people/${personId}/programs/${program.id}/entries`, {
      key: `e2e-${program.id}`,
      kind: 'DONE',
      lap: 1,
      week: 1,
      workoutId: first.id,
      routineName: first.name,
      happenedAt: new Date().toISOString(),
    });
    // Pat puts a workout in at the very front, behind where Fran is, and one at the end.
    const path = `/api/people/${pat.personId}/programs`;
    const [original] = await call(request, pat.signed, 'get', path);
    const routines: { id: number; name: string }[] = await call(request, pat.signed, 'get', `/api/people/${pat.personId}/routines`);
    const routineId = routines.find((r) => r.name === 'Pull Day')!.id;
    const kept = original.workouts.map((w: { id: number; week: number; routineId: number }) => ({ id: w.id, week: w.week, routineId: w.routineId }));
    await call(request, pat.signed, 'put', `${path}/${original.id}`, {
      name: NAME,
      timesAround: 2,
      version: original.version,
      workouts: [{ week: 1, routineId }, ...kept, { week: 2, routineId }],
    });

    const programUrl = `/app/routines/program/${program.id}`;
    await page.goto(programUrl);
    await expect(page.getByText('1 of 8 done')).toBeVisible();
    await page.getByRole('button', { name: LINE }).click();
    await expect(page.getByRole('region', { name: 'Added' })).toContainText('Pull Day');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    return { programUrl };
  },

  async navigate(page, { programUrl }) {
    await openInApp(page, programUrl);
  },

  async act(page) {
    await page.getByRole('button', { name: LINE }).click();
  },

  // Mode-independent: this IS the parity claim.
  async assert(page, _state, { mode }) {
    const sheet = page.getByRole('dialog', { name: `Pat updated ${NAME}` });
    await expect(sheet.getByRole('region', { name: 'Added' })).toContainText('Weeks 1 and 2');
    await expect(sheet.getByText(/You carry on from where you are/)).toBeVisible();
    const offline = mode === 'hard-offline' || mode === 'pinned-offline';
    for (const name of ['Keep mine', 'Update my copy']) {
      await expect(sheet.getByRole('button', { name })).toBeEnabled({ enabled: !offline });
    }
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByText('1 of 8 done')).toBeVisible();
  },

  async afterReconnect(page) {
    await page.getByRole('button', { name: LINE }).click();
    const update = page.getByRole('button', { name: 'Update my copy' });
    await expect(update).toBeEnabled({ timeout: 15000 });
    await update.click();
    // Four new workouts, and the one that went in behind Fran is passed over: 8 + 4 - 1, and what comes next hasn't
    // moved.
    await expect(page.getByText('1 of 11 done')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: LINE })).toHaveCount(0);
    await page.getByRole('link', { name: 'Log' }).click();
    await expect(programOnLog(page, NAME)).toContainText('Leg Day');
  },
});
