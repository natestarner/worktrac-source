import { expect, test, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { waitForOutboxDrain } from './support/offline';
import { forEachConnectivityMode } from './support/parity';
import { call, programOnLog, signedIn } from './support/programs';
import { closeNumbers, finishRoutine, numbersPage, openNumbers } from './support/timed';

// Swapped in a program's timed workout and saved with its time but no reps, an exercise opened from History under
// another one's name, as "Not done in the last 4 weeks" (Nate, 2026-12-30). The workout is done online; opening it is
// what must read the same in every mode, since the page comes from the History this device holds.

const PROGRAM = 'Zorp Start';
const ROUTINE = 'Zorp Full Body';
const PLANNED = 'Glute Bridge';
const DONE = 'Air Squat';
const WITH_REPS = 'Wall Push-up';

const player = (page: Page) => page.getByRole('region', { name: 'Routine player' });
const title = (page: Page) => page.locator('.exercise-head h2');

async function openSection(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

async function openFromHistory(page: Page) {
  await openSection(page, 'History', /\/app\/history$/);
  await page.getByRole('button', { name: `View progress for ${DONE}` }).click();
}

async function expectItsOwnPage(page: Page) {
  await expect(page).toHaveURL(/\/app\/trends\/exercise\//);
  await expect(title(page)).toHaveText(DONE);
  await expect(page.getByRole('heading', { name: 'Nothing to chart yet' })).toBeVisible();
  await expect(page.getByTestId('recent-workouts').getByRole('listitem')).toHaveText(/^Today.*BW · 0:\d\d$/);
}

forEachConnectivityMode<void>('an exercise swapped in and saved without reps opens as itself, in every mode', {
  async setup(page, request) {
    test.slow(); // the routine is played in real time
    await registerHousehold(page, request, 'Petra');
    const signed = await signedIn(page, request);
    const personId = (await call(request, signed, 'get', '/api/people'))[0].id;
    const catalog: { id: number; name: string }[] = await call(request, signed, 'get', '/api/exercises');
    const id = (name: string) => catalog.find((e) => e.name === name)!.id;
    const step = { section: 'main', stepMode: 'countdown', durationSeconds: 6, restAfterSeconds: 0 };
    const routine = await call(request, signed, 'post', `/api/people/${personId}/routines`, {
      name: ROUTINE,
      routineType: 'timed',
      rounds: 1,
      exercises: [
        { ...step, exerciseId: id(PLANNED), alternatives: [{ exerciseId: id(DONE) }] },
        { ...step, exerciseId: id(WITH_REPS) },
      ],
    });
    const program = await call(request, signed, 'post', `/api/people/${personId}/programs`, {
      name: PROGRAM,
      timesAround: 1,
      workouts: [{ week: 1, routineId: routine.id }],
    });
    await call(request, signed, 'post', `/api/people/${personId}/programs/${program.id}/start`, {});
    await page.reload();
    await expect(programOnLog(page, PROGRAM)).toBeVisible();

    await programOnLog(page, PROGRAM).getByRole('button', { name: /^Start/ }).click();
    await player(page).getByRole('button', { name: /^Swap/ }).click();
    await page.getByRole('dialog', { name: `Swap ${PLANNED}` }).getByRole('button', { name: new RegExp(`^${DONE}`) }).click();
    // The clock waited for the pick, and goes on with a tap (Nate, 2027-01-01).
    await player(page).getByRole('button', { name: 'Resume', exact: true }).click();
    await openNumbers(page);
    await numbersPage(page).getByRole('button', { name: new RegExp(`^${WITH_REPS}`) }).click();
    const line = page.getByRole('dialog', { name: WITH_REPS });
    await line.getByLabel('Reps', { exact: true }).fill('4');
    await line.getByRole('button', { name: 'Done', exact: true }).click();
    await closeNumbers(page);
    await finishRoutine(page);
    await page.getByRole('dialog', { name: 'Program finished' }).getByRole('button', { name: 'Done', exact: true }).click();
    await waitForOutboxDrain(page);
    await openSection(page, 'History', /\/app\/history$/);
    // Saved as what was done, and not as what was planned.
    await expect(page.getByRole('button', { name: `View progress for ${DONE}` })).toBeVisible();
    await expect(page.getByRole('button', { name: `View progress for ${PLANNED}` })).toHaveCount(0);
  },

  act: openFromHistory,
  assert: expectItsOwnPage,
});
