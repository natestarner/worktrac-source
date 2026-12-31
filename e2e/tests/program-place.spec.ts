import { expect, test } from '@playwright/test';
import { call, endToTheLog, finishRoutine, householdWithProgram } from './support/programs';

const PROGRAM = 'Zorp Plan';
const DAYS = { 'Day A': ['Barbell Bench Press'], 'Day B': ['Barbell Back Squat'], 'Day C': ['Barbell Row'], 'Day D': ['Plank'] };

// A jump is kept as a week's number, and an edit gives the weeks after a removed one another number. The builder says so
// first, and there is always a next workout: "0 of 0 done" had no way on (Duet, 2026-12-31, F05).
test('removing a week after a jump warns first, and still leaves you a next workout', async ({ page, request }) => {
  const { signed, personId, programId } = await householdWithProgram(page, request, 'Nora', {
    name: PROGRAM, routines: DAYS, weeks: [['Day A'], ['Day B'], ['Day C'], ['Day D']],
  });
  const path = `/api/people/${personId}/programs/${programId}/entries`;
  const [program] = await call(request, signed, 'get', `/api/people/${personId}/programs`);
  await call(request, signed, 'post', path, { key: crypto.randomUUID(), kind: 'DONE', lap: 1, workoutId: program.workouts[0].id });
  await page.reload();

  // To the last week, from the program's own page.
  await page.goto(`/app/routines/program/${programId}`);
  await page.getByRole('button', { name: `More: ${PROGRAM}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Go to another week' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Week 4/ }).click();
  await expect(page.getByRole('button', { name: 'Start Day D' })).toBeVisible();
  await expect(page.getByText('1 of 2 done')).toBeVisible();

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const builder = page.getByRole('region', { name: 'Program builder' });
  await builder.getByRole('button', { name: /^Edit Week 2/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await builder.getByRole('button', { name: 'Save', exact: true }).click();
  const ask = page.getByRole('dialog', { name: 'Save with the weeks moved?' });
  await expect(ask).toContainText('You are partway through this program.');
  await ask.getByRole('button', { name: 'Save', exact: true }).click();

  await expect(page.getByRole('button', { name: 'Start Day D' })).toBeVisible();
  await expect(page.getByText('1 of 2 done')).toBeVisible();
  await expect(page.locator('.program-week-head').first()).toContainText('Week 3');
});

// Started on its own, it counted for nothing in the program (Duet, 2026-12-31, F10).
test('the first workout of a program you have not started starts the program first', async ({ page, request }) => {
  const { programId } = await householdWithProgram(page, request, 'Nora', {
    name: PROGRAM, routines: DAYS, weeks: [['Day A', 'Day B']], started: false,
  });
  await page.goto(`/app/routines/program/${programId}`);
  await page.getByRole('button', { name: 'Day A', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Day A' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start Day A' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Start program' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start program' }).click();
  await page.getByRole('button', { name: 'Start Day A' }).click();
  await finishRoutine(page);
  await endToTheLog(page);
  await expect(page.getByRole('region', { name: PROGRAM, exact: true })).toContainText('1 of 2 done');
  await expect(page.getByRole('region', { name: PROGRAM, exact: true })).toContainText('Day B');
});
