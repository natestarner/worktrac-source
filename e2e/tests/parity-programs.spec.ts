import { expect, Page } from '@playwright/test';
import { forEachConnectivityMode } from './support/parity';
import { call, endToTheLog, finishRoutine, householdWithProgram, programOnLog, SeededProgram } from './support/programs';
import { openTrends } from './support/trends';

// Doing a program (docs/architecture/programs.md): what's next, what counts, and how it ends are worked out on the
// device, so all of it is the same with no signal, and the server ends up with the same facts.

const BENCH = 'Barbell Bench Press';

async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

// The next workout, from the card on Log to its end sheet.
async function doNext(page: Page, program: string, routine: string, weight: number) {
  await programOnLog(page, program).getByRole('button', { name: `Start ${routine}` }).click();
  return finishRoutine(page, weight);
}

const entriesOf = async (page: Page, { signed, personId, programId }: SeededProgram) => {
  const programs = await call(page.request, signed, 'get', `/api/people/${personId}/programs`);
  return programs.find((p: { id: number }) => p.id === programId).mine.entries.map((e: { kind: string }) => e.kind);
};

forEachConnectivityMode<SeededProgram>('the last workout of a program finishes it, in every mode', {
  setup: async (page, request) => {
    const seeded = await householdWithProgram(page, request, 'Nora', {
      name: 'Zorp Strong',
      routines: { 'Push Day': [BENCH] },
      weeks: [['Push Day']],
      timesAround: 2,
    });
    const ask = await doNext(page, 'Zorp Strong', 'Push Day', 45);
    // Which program, and how far along with this one done.
    await expect(ask.locator('.brand-card')).toContainText(/Zorp Strong\s*1 of 2 done/);
    await endToTheLog(page);
    await expect(programOnLog(page, 'Zorp Strong')).toContainText('1 of 2 done');
    // On the device, so what it came to can be worked out without a signal.
    await openTab(page, 'History', /\/app\/history$/);
    await expect(page.locator('.history-card').first()).toContainText('Push Day');
    return seeded;
  },

  navigate: async (page) => {
    await expect(programOnLog(page, 'Zorp Strong')).toContainText('Week 2, workout 1');
  },

  act: async (page) => {
    const ask = await doNext(page, 'Zorp Strong', 'Push Day', 50);
    await expect(ask.locator('.brand-card')).toContainText(/Zorp Strong\s*2 of 2 done/);
    await ask.getByRole('button', { name: 'End workout' }).click();
    // A page of its own, once the workout is kept (Nate, 2027-01-01).
    const finished = page.getByRole('dialog', { name: 'Program finished' });
    await expect(finished.getByRole('heading', { name: 'You finished Zorp Strong' })).toBeVisible();
    await expect(finished.locator('.brand-card')).toContainText(/2\s*workouts\s*2\s*weeks/);
    await expect(finished.getByRole('listitem')).toHaveText(/Barbell Bench Press45 .*50 lb/);
    await expect(finished.getByRole('button', { name: /Do it again/ })).toBeVisible();
    await finished.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(finished).toHaveCount(0);
  },

  assert: async (page) => {
    const card = programOnLog(page, 'Zorp Strong');
    await expect(card).toContainText('2 of 2 done');
    await expect(card).toContainText('Program finished');
    await expect(card.getByRole('button', { name: 'Do it again' })).toBeVisible();
  },

  afterReconnect: async (page, seeded) => {
    expect(await entriesOf(page, seeded)).toEqual(['DONE', 'DONE']);
    await page.reload();
    await expect(programOnLog(page, 'Zorp Strong')).toContainText('2 of 2 done');
  },
});

forEachConnectivityMode<SeededProgram>('the next workout counts from the Routines tab too, in every mode', {
  setup: (page, request) =>
    householdWithProgram(page, request, 'Nora', {
      name: 'Zorp Strong',
      routines: { 'Push Day': [BENCH], 'Leg Day': ['Barbell Back Squat'] },
      weeks: [['Push Day', 'Leg Day']],
    }),

  navigate: async (page) => {
    await openTab(page, 'Routines', /\/app\/routines$/);
  },

  act: async (page) => {
    await page.getByRole('button', { name: 'Start Push Day' }).click();
    await finishRoutine(page);
    await endToTheLog(page);
  },

  assert: async (page) => {
    await openTab(page, 'Log', /\/app\/log$/);
    await expect(programOnLog(page, 'Zorp Strong')).toContainText('1 of 2 done');
    await expect(programOnLog(page, 'Zorp Strong').getByRole('button', { name: 'Start Leg Day' })).toBeVisible();
    // Once on the page: "Start a routine" leaves out whichever is next, and has the one just done again.
    await expect(page.getByRole('button', { name: 'Start Leg Day' })).toHaveCount(1);
    await expect(page.locator('.picker-routines').getByRole('button', { name: 'Start Push Day' })).toBeVisible();
  },

  afterReconnect: async (page, seeded) => {
    expect(await entriesOf(page, seeded)).toEqual(['DONE']);
  },
});

forEachConnectivityMode<SeededProgram>('skipping, undoing and repeating a week, in every mode', {
  setup: (page, request) =>
    householdWithProgram(page, request, 'Nora', {
      name: 'Zorp Strong',
      routines: { 'Push Day': [BENCH], 'Leg Day': ['Barbell Back Squat'], 'Arm Day': ['Dumbbell Bicep Curl'] },
      weeks: [['Push Day', 'Leg Day'], ['Arm Day']],
    }),

  navigate: async (page) => {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await page.getByRole('button', { name: 'Zorp Strong', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Zorp Strong' })).toBeVisible();
  },

  act: async (page) => {
    const choose = async (workout: string, choice: string) => {
      await page.getByRole('button', { name: workout, exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: choice }).click();
    };
    await choose('Push Day', 'Skip it');
    await expect(page.getByText('Skipped', { exact: true })).toBeVisible();
    await choose('Push Day', 'Undo skip');
    await expect(page.getByText('Skipped', { exact: true })).toHaveCount(0);
    await choose('Push Day', 'Mark as done');
    await choose('Leg Day', 'Skip it');
    // Week 1 is behind them: the page moves on by itself.
    await expect(page.getByRole('button', { name: 'Start Arm Day' })).toBeVisible();
    await page.getByRole('button', { name: 'More: Zorp Strong' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Go to another week' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Week 1/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Go to week 1' }).click();
  },

  assert: async (page) => {
    await expect(page.getByRole('button', { name: 'Start Push Day' })).toBeVisible();
    await expect(page.getByText('0 of 3 done')).toBeVisible();
  },

  afterReconnect: async (page, seeded) => {
    expect(await entriesOf(page, seeded)).toEqual(['SKIPPED', 'UNDONE', 'DONE', 'SKIPPED', 'GO_TO']);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Start Push Day' })).toBeVisible();
  },
});

// Which program a workout was in (Nate, 2026-12-29): a line in History, a row on Trends, and what went up on the
// program's page, all from what this device holds.
forEachConnectivityMode<SeededProgram>('a program shows in History and Trends, in every mode', {
  setup: async (page, request) => {
    const seeded = await householdWithProgram(page, request, 'Nora', {
      name: 'Zorp Strong',
      routines: { 'Push Day': [BENCH] },
      weeks: [['Push Day']],
      timesAround: 3,
    });
    await doNext(page, 'Zorp Strong', 'Push Day', 45);
    await endToTheLog(page);
    await doNext(page, 'Zorp Strong', 'Push Day', 50);
    await endToTheLog(page);
    // Both on the device before any mode cuts the network.
    await openTab(page, 'History', /\/app\/history$/);
    await expect(page.locator('.history-group-label--program')).toHaveCount(2, { timeout: 15000 });
    await page.waitForLoadState('networkidle');
    return seeded;
  },

  act: async (page) => {
    // Each names its week, the second time around the second one, and opens the program.
    await openTab(page, 'History', /\/app\/history$/);
    const labels = page.locator('.history-group-label--program');
    await expect(labels).toHaveText([/Push Day.*Zorp Strong.*Week 2/, /Push Day.*Zorp Strong.*Week 1/]);
    await labels.last().click();
    await expect(page.getByRole('heading', { name: 'Zorp Strong' })).toBeVisible();
    await page.getByRole('button', { name: '← History' }).click();
    await expect(labels.last()).toBeInViewport();
  },

  assert: async (page) => {
    await openTrends(page);
    const row = page.getByTestId('program-card').getByRole('button');
    await expect(row).toContainText('Week 3 of 3 · 2 of 3 done');
    await expect(row).toContainText('1 of 1 up since week 1');
    await row.click();
    await expect(page.getByRole('region', { name: 'Since week 1' }).getByRole('listitem')).toHaveText(/Barbell Bench Press.*45 → 50 lb/);
    // A finished workout has the sets done in it, and its day in History.
    await page.getByRole('button', { name: /^Week 1/ }).click();
    await page.getByRole('button', { name: 'Push Day', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Push Day' });
    await expect(sheet.getByRole('listitem')).toHaveText(/Barbell Bench Press.*45lb×8/);
    await sheet.getByRole('button', { name: 'Open in History' }).click();
    await expect(page.locator('.history-group-label--program').last()).toContainText('Week 1');
    await page.getByRole('button', { name: '← Back to Zorp Strong' }).click();
    // Still on the week it was opened from: one step back to the page, the next one out of it.
    await expect(page.locator('.program-row-open')).toHaveText(['Push Day']);
    await page.getByRole('button', { name: '← Week 3' }).click();
    await page.getByRole('button', { name: '← Trends' }).click();
    await expect(row).toBeVisible();
  },
});
