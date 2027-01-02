import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, intoNextWorkout, logSetAt, pickExercise, prCelebration, setStepperPair, startNewRoutine, showMyRoutines, tapCelebrationAway } from './support/exercises';
import { openRoutineSort, routineCard, routineNames } from './support/routineCards';

// The routines list hand-off, phase 1 (Duet's loop 1, Dec 20, 2026): a card per routine that opens
// the routine's own page, a sort that is remembered per person, search and filter chips, an empty
// state that shows what a routine looks like, one PR rule for an est. 1RM tie, and the build code in
// Help. The unit tests pin the words (routineCard.test.js); what only a browser can prove is the
// navigation, the per-person memory across a reload and the celebration. The page opening and
// starting in every connectivity mode is parity-routine-page.spec.ts.

const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';

function tab(page: Page, name: string) {
  return page.getByLabel('Sections').getByRole('link', { name, exact: true });
}

// Routines made through the API, as the signed-in owner. Each goes on top, so the list reads in
// reverse of the order given.
async function seedRoutines(page: Page, request: APIRequestContext, routines: Array<Record<string, unknown>>) {
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const { apiUrl } = await (await request.get('/config.json')).json();
  const headers = { Authorization: `Bearer ${token}` };
  const people = await (await request.get(`${apiUrl}/api/people`, { headers })).json();
  const catalog: Array<{ id: number; name: string }> = await (await request.get(`${apiUrl}/api/exercises`, { headers })).json();
  const idOf = (name: string) => catalog.find((e) => e.name === name)!.id;
  for (const routine of routines) {
    const { exerciseNames, ...rest } = routine as { exerciseNames: string[] };
    const exercises = exerciseNames.map((name) => ({ exerciseId: idOf(name), ...(rest.routineType === 'timed' ? { stepMode: 'countdown', durationSeconds: 60 } : {}) }));
    const res = await request.post(`${apiUrl}/api/people/${people[0].id}/routines`, { headers, data: { ...rest, exercises } });
    expect(res.ok()).toBeTruthy();
  }
  // Seeded behind the app's back: a reload refetches the routines (routine-reorder.spec.ts says why).
  await page.reload();
  await expect(tab(page, 'Routines')).toBeVisible();
}

test.describe('routines list', () => {
  test('a card opens its routine page, from the Routines tab and from the Log page', async ({ page, request }) => {
    await registerHousehold(page, request, 'Wren');
    await tab(page, 'Routines').click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Zorp Push');
    await addExerciseToRoutine(page, BENCH);
    await addExerciseToRoutine(page, PRESS);
    await page.getByRole('button', { name: 'Save routine' }).click();

    // The card: what kind of workout it is, its name, the drawings as one item, its size, when it was done
    // and a round Start.
    const card = routineCard(page, 'Zorp Push');
    await expect(card.getByText('Upper push', { exact: true })).toBeVisible();
    await expect(card.getByText('2 exercises · Self-paced', { exact: true })).toBeVisible();
    await expect(card.getByRole('img', { name: `2 exercises: ${BENCH}, ${PRESS}` })).toBeVisible();
    await expect(card.getByText('Not done yet', { exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Start Zorp Push', exact: true })).toBeVisible();

    // Its name opens the routine's page, which says where Back goes and keeps Routines lit.
    await card.getByRole('button', { name: 'Zorp Push', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/routines\/\d+$/);
    await expect(page.getByRole('heading', { name: 'Zorp Push', level: 1 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Steps' }).getByRole('listitem')).toHaveCount(2);
    await expect(tab(page, 'Routines')).toHaveAttribute('aria-current', 'page');
    await page.getByRole('button', { name: '← Routines' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);

    // From the Log page's "Start a routine", the page is still the Log tab's (Duet, round 1).
    await tab(page, 'Log').click();
    await page.getByRole('button', { name: 'Zorp Push', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Zorp Push', level: 1 })).toBeVisible();
    await expect(tab(page, 'Log')).toHaveAttribute('aria-current', 'page');
    await expect(tab(page, 'Routines')).not.toHaveAttribute('aria-current', 'page');
    await page.getByRole('button', { name: '← Log' }).click();
    await expect(page).toHaveURL(/\/app\/log$/);

    // And Start on the page starts it.
    await page.getByRole('button', { name: 'Zorp Push', exact: true }).click();
    await page.getByRole('button', { name: 'Start Zorp Push', exact: true }).click();
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
  });

  test('sort is remembered per person, and search narrows the list', async ({ page, request }) => {
    await registerHousehold(page, request, 'Odile');
    await seedRoutines(page, request, [
      { name: 'Zorp Beta', exerciseNames: [BENCH] },
      { name: 'Zorp Gamma', routineType: 'timed', exerciseNames: [PRESS] },
      { name: 'Zorp Alpha', exerciseNames: [BENCH, PRESS] },
    ]);
    await tab(page, 'Routines').click();
    await expect.poll(() => routineNames(page)).toEqual(['Zorp Alpha', 'Zorp Gamma', 'Zorp Beta']);
    // The count is the search's hint since Duet loop 4 ("Search 3 routines").
    await expect(page.getByRole('searchbox', { name: 'Search routines' })).toHaveAttribute('placeholder', 'Search 3 routines');

    // Name A–Z, kept through a reload.
    const sort = await openRoutineSort(page);
    await expect(sort.getByRole('button', { name: 'Your order' })).toHaveAttribute('aria-pressed', 'true');
    await sort.getByRole('button', { name: 'Name A–Z' }).click();
    await expect(page.getByRole('button', { name: 'Sort: Name A–Z', exact: true })).toBeVisible();
    await expect.poll(() => routineNames(page)).toEqual(['Zorp Alpha', 'Zorp Beta', 'Zorp Gamma']);
    await page.reload();
    await tab(page, 'Routines').click();
    await expect(page.getByRole('button', { name: 'Sort: Name A–Z', exact: true })).toBeVisible();
    await expect.poll(() => routineNames(page)).toEqual(['Zorp Alpha', 'Zorp Beta', 'Zorp Gamma']);

    // Search by name, ignoring case.
    await page.getByRole('searchbox', { name: 'Search routines' }).fill('zorp b');
    await expect.poll(() => routineNames(page)).toEqual(['Zorp Beta']);
    await expect(page.locator('.routines-count')).toHaveText('1 of 3');
    await page.getByRole('button', { name: 'Clear search' }).click();

    await expect.poll(() => routineNames(page)).toEqual(['Zorp Alpha', 'Zorp Beta', 'Zorp Gamma']);
    // The filter chips are gone (Duet loop 5, N6): search and the sort are the list's controls.
    await expect(page.getByRole('group', { name: 'Filter routines' })).toHaveCount(0);
  });

  test('with no routines, the empty state shows what one looks like and offers New routine', async ({ page, request }) => {
    await registerHousehold(page, request, 'Pell');
    await tab(page, 'Routines').click();
    // With none of their own they land on Explore (Duet loop 5, N7); the empty state is Routines'.
    await showMyRoutines(page);
    await expect(page.getByText('No routines yet.', { exact: true })).toBeVisible();
    await expect(page.locator('.routines-empty-fan img')).toHaveCount(3);
    // No search, sort or count over an empty list, and one New routine.
    await expect(page.getByRole('searchbox', { name: 'Search routines' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Sort: / })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'New routine' })).toHaveCount(1);
  });

  // One PR rule (Nate, Dec 20, 2026): an equal est. 1RM at a heavier weight is a new record. The
  // 110 x 1 first keeps top weight out of it, so only the est. 1RM tie can celebrate the third set.
  test('an equal est. 1RM at a heavier weight is celebrated as a new PR', async ({ page, request }) => {
    await registerHousehold(page, request, 'Tarn');
    await pickExercise(page, BENCH);
    await logSetAt(page, 110, 1); // est. 110, and the top weight
    await logSetAt(page, 95, 10); // est. 126.7: an est. 1RM record
    await intoNextWorkout(page, BENCH, '95lb×10');

    await setStepperPair(page, 100, 8); // est. 126.7 again, at a heavier weight than 95
    await page.getByRole('button', { name: 'Log set' }).click();
    const celebration = prCelebration(page);
    await expect(celebration.getByText('New PR!', { exact: true })).toBeVisible();
    await tapCelebrationAway(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
  });

  test('Help names the build this screen came from', async ({ page, request }) => {
    await registerHousehold(page, request, 'Quill');
    // Help's sections fold (Duet loop 5); the deep link opens "Getting help", where the line is.
    await page.goto('/app/help#trouble');
    await expect(page.getByText(/^This copy of Huddle is Build [0-9a-f]{7,}\./)).toBeVisible();
  });
});
