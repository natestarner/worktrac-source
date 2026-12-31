import { expect, test, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { addPerson } from './support/people';
import { chooseFromRoutineMenu } from './support/routineCards';
import { closeNumbers, finishRoutine, numbersPage, openNumbers } from './support/timed';

// One device, two people, each doing their own exercise in a timed family routine: whoever differs has it
// named on their tile, their name opens their own sheet, somebody who dropped out rejoins in one tap, and
// the review can say afterwards that some of it was another exercise.

const NAME = 'Zorp Circuit';
const PUSH_UP = 'Push-up';
const KNEE = 'Knee Push-up';

const player = (page: Page) => page.getByRole('region', { name: 'Routine player' });

test('each person does their own exercise in a family routine', async ({ page, request }) => {
  const email = await registerHousehold(page, request, 'Petra');
  await setEarlyAccess(request, email, 'timed_routines');
  await setEarlyAccess(request, email, 'family_routines');
  await page.reload();
  await addPerson(page, 'Milo');
  await page.getByRole('button', { name: 'Petra', exact: true }).click();
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  const builder = routineBuilder(page);
  await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExercisesToRoutine(page, [PUSH_UP]);
  await builder.getByRole('switch', { name: 'Family' }).check();
  await builder.getByRole('switch', { name: 'Timed' }).check();
  await builder.getByRole('button', { name: new RegExp(`^Details: ${PUSH_UP}`) }).click();
  const step = page.getByRole('dialog', { name: PUSH_UP });
  await step.getByRole('button', { name: 'Until done' }).click();
  await step.getByRole('button', { name: /^Add an alternative/ }).click();
  const add = page.getByRole('dialog', { name: 'Add an alternative' });
  await add.getByRole('textbox', { name: 'Search all exercises' }).fill(KNEE);
  await add.getByRole('button', { name: new RegExp(`^${KNEE}`) }).first().click();
  await step.getByRole('button', { name: 'Done', exact: true }).click();
  await builder.getByRole('button', { name: 'Save routine' }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);

  // Milo picks theirs on the routine's page, without the builder.
  await page.getByRole('button', { name: 'Milo', exact: true }).click();
  await page.getByRole('link', { name: 'Routines' }).click();
  await page.getByText(NAME, { exact: true }).click();
  await page.getByRole('button', { name: new RegExp(`or ${KNEE}`) }).click();
  await page.getByRole('dialog', { name: 'Which one will you do?' }).getByRole('button', { name: new RegExp(`^${KNEE}`) }).click();
  await expect(page.getByText(`Instead of ${PUSH_UP}`, { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Petra', exact: true }).click();
  await page.getByRole('link', { name: 'Routines' }).click();
  await page.getByRole('button', { name: `Start ${NAME}` }).click();
  const who = page.getByRole('dialog');
  await who.getByRole('checkbox', { name: 'Milo' }).check();
  await who.getByRole('button', { name: 'Start for 2' }).click();
  await player(page).getByRole('button', { name: 'Skip step' }).click();

  // The big picture is the routine's own on a tie; Milo's tile says what Milo does.
  await expect(player(page).getByRole('heading', { name: PUSH_UP, exact: true })).toBeVisible();
  await expect(player(page).getByText(KNEE, { exact: true })).toBeVisible();

  // Their name is their sheet. Out, and back in with one tap.
  await player(page).getByText('Milo', { exact: true }).click();
  const milo = page.getByRole('dialog');
  await expect(milo.getByText(`Instead of ${PUSH_UP}`)).toBeVisible();
  // The alternatives wait behind Swap, and fold away again once one is picked.
  await expect(milo.getByRole('button', { name: 'Something else' })).toHaveCount(0);
  await milo.getByRole('button', { name: 'Swap', exact: true }).click();
  await milo.getByRole('button', { name: new RegExp(`^${KNEE}`) }).click();
  await expect(milo.getByRole('button', { name: 'Something else' })).toHaveCount(0);
  await milo.getByRole('button', { name: 'Drop out' }).click();
  await player(page).getByText('Tap to rejoin').click();
  await player(page).getByRole('button', { name: 'Petra done' }).click();
  await player(page).getByRole('button', { name: 'Milo done' }).click();
  await player(page).getByRole('button', { name: /^Everyone.s done/ }).click();
  await openNumbers(page);

  // Petra did the knee version too, and says so here.
  await numbersPage(page).getByRole('button', { name: `Petra, ${PUSH_UP}`, exact: false }).click();
  await page.getByRole('dialog', { name: PUSH_UP }).getByRole('button', { name: 'Swap', exact: true }).click();
  const did = page.getByRole('dialog', { name: 'What did Petra do?' });
  await did.getByRole('button', { name: new RegExp(`^${KNEE}`) }).click();
  await did.getByRole('switch', { name: 'Keep for next time' }).click();
  await did.getByRole('button', { name: 'Done', exact: true }).click();
  const line = page.getByRole('dialog', { name: KNEE });
  await line.getByLabel('Reps', { exact: true }).fill('9');
  await line.getByRole('button', { name: 'Done', exact: true }).click();
  await closeNumbers(page);
  await finishRoutine(page);

  // Saved as what was done, and kept.
  await page.goto('/app/history');
  await expect(page.getByText(KNEE, { exact: true }).first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(PUSH_UP, { exact: true })).toHaveCount(0);
  await page.goto('/app/routines');
  await page.getByText(NAME, { exact: true }).click();
  await expect(page.getByText(`Instead of ${PUSH_UP}`, { exact: true })).toBeVisible();
});

// "Replace" writes a new step (docs/architecture/data-model-reference.md, "Replacing an exercise"): what somebody
// else planned, or does instead, was for the old exercise.
test('replacing an exercise in a family routine keeps your own reps and nobody else\u2019s', async ({ page, request }) => {
  const PLANK = 'Plank';
  const email = await registerHousehold(page, request, 'Petra');
  await setEarlyAccess(request, email, 'timed_routines');
  await setEarlyAccess(request, email, 'family_routines');
  await page.reload();
  await addPerson(page, 'Milo');
  await page.getByRole('button', { name: 'Petra', exact: true }).click();
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  const builder = routineBuilder(page);
  const sheet = (name: string) => page.getByRole('dialog', { name, exact: true });
  const setReps = async (name: string, reps: string) => {
    await builder.getByRole('button', { name: new RegExp(`^Details: ${name}`) }).click();
    // One quiet row on a new routine; open once somebody has targets here.
    const reveal = sheet(name).getByRole('button', { name: /^Add your targets/ });
    const field = sheet(name).getByRole('textbox', { name: /^Target reps/ });
    await expect(reveal.or(field)).toBeVisible();
    if (await reveal.isVisible()) await reveal.click();
    await field.fill(reps);
    await sheet(name).getByRole('button', { name: 'Done', exact: true }).click();
  };
  const save = async () => {
    await builder.getByRole('button', { name: /^Save( routine)?$/ }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
  };

  await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExercisesToRoutine(page, [PUSH_UP, PLANK]);
  await builder.getByRole('switch', { name: 'Family' }).check();
  await builder.getByRole('switch', { name: 'Timed' }).check();
  await setReps(PUSH_UP, '12');
  await save();

  // Milo plans 5 on the same step.
  await page.getByRole('button', { name: 'Milo', exact: true }).click();
  await page.getByRole('link', { name: 'Routines' }).click();
  await chooseFromRoutineMenu(page, NAME, 'Edit');
  await setReps(PUSH_UP, '5');
  await save();

  await page.getByRole('button', { name: 'Petra', exact: true }).click();
  await page.getByRole('link', { name: 'Routines' }).click();
  await chooseFromRoutineMenu(page, NAME, 'Edit');
  await builder.getByRole('button', { name: new RegExp(`^Details: ${PUSH_UP}`) }).click();
  await sheet(PUSH_UP).getByRole('button', { name: /^Replace: / }).click();
  const picker = sheet(`Replace ${PUSH_UP}`);
  await picker.getByRole('textbox', { name: 'Search all exercises' }).fill(KNEE);
  await picker.getByRole('button', { name: new RegExp(`^${KNEE}`) }).first().click();
  await sheet(KNEE).getByRole('button', { name: 'Done', exact: true }).click();
  // The lists are slow to be fetched again: Edit straight after, for either of them, opens what was just saved.
  await page.route(/\/api\/people\/\d+\/routines(\?.*)?$/, async (route) => {
    if (route.request().method() === 'GET') await new Promise((resolve) => setTimeout(resolve, 6000));
    await route.continue();
  });
  await save();

  await chooseFromRoutineMenu(page, NAME, 'Edit');
  await expect(builder.getByRole('button', { name: `Details: ${KNEE} (1 of 2)` })).toBeVisible();
  await expect(builder.getByText(/12 reps/)).toBeVisible();
  await builder.getByRole('button', { name: 'Cancel', exact: true }).click();

  await page.getByRole('button', { name: 'Milo', exact: true }).click();
  await page.getByRole('link', { name: 'Routines' }).click();
  await chooseFromRoutineMenu(page, NAME, 'Edit');
  await expect(builder.getByRole('button', { name: `Details: ${KNEE} (1 of 2)` })).toBeVisible();
  // Petra's plan for the new exercise shows (utils/planTargets.js); Milo's own 5 was for the old one.
  await expect(builder.getByText(/\b12 reps/)).toBeVisible();
  await expect(builder.getByText(/\b5 reps/)).toHaveCount(0);
});
