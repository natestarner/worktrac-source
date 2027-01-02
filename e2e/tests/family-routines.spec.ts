import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { addMemberLogin, loginAs, registerHousehold, setEarlyAccess } from './support/auth';
import { addExerciseToRoutine, dismissPrCelebration, startNewRoutine, tapLogSet } from './support/exercises';
import { waitForOutboxDrain } from './support/offline';
import { openPersonSheet, openProfile } from './support/peopleList';
import { enterReorder, openRoutineMenu, routineCard, routineMenuItem, routineNames } from './support/routineCards';

// Family routines (phase 2a): one routine shared with the household, behind a per-household early
// access switch. FamilyRoutineTest covers every status code; what only a browser can prove is that
// the switch appears only where it may, that saving it puts the routine on everyone's list with a
// Family tag, that a member who doesn't manage it sees it locked -- startable, with no way to change
// it and (on a routine that isn't timed) no target fields -- and that each person puts it wherever
// they like in their own list (V140) without moving it in anyone else's. The offline half is
// parity-family-routine.spec.ts.

const BENCH = 'Barbell Bench Press';

async function addPerson(page: Page, name: string) {
  await page.getByRole('button', { name: '+ Add person' }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill(name);
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('.app-chrome').getByRole('button', { name, exact: true })).toBeVisible();
}

// A person's pill by name, mid-workout or not ("Resting Nate Workout in progress").
function personPill(page: Page, name: string) {
  return page.locator('.person-pill-scroll').getByRole('button', { name: new RegExp(`\\b${name}\\b`) });
}

function routinesTab(page: Page) {
  return page.getByLabel('Sections').getByRole('link', { name: 'Routines' });
}

// The word Family on one routine's card.
function familyTagOn(page: Page, name: string) {
  return routineCard(page, name).locator('.type-line-other', { hasText: 'Family' });
}

// The routine cards' names, in the order drawn. Polled by callers: a saved order refetches, so the
// list re-draws a beat after Done (routine-reorder.spec.ts says why a one-shot read is wrong).
async function routineOrder(page: Page) {
  return routineNames(page);
}

// Routines made through the API, as the signed-in owner, in the order given (each goes on top).
async function seedRoutine(page: Page, request: APIRequestContext, personName: string, name: string, family: boolean) {
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const { apiUrl } = await (await request.get('/config.json')).json();
  const headers = { Authorization: `Bearer ${token}` };
  const people = await (await request.get(`${apiUrl}/api/people`, { headers })).json();
  const person = people.find((p: { name: string }) => p.name === personName);
  const catalog = await (await request.get(`${apiUrl}/api/exercises`, { headers })).json();
  const res = await request.post(`${apiUrl}/api/people/${person.id}/routines`, {
    headers,
    data: { name, family, exercises: [{ exerciseId: catalog[0].id }] },
  });
  expect(res.ok()).toBeTruthy();
}

test.describe('Family routines', () => {
  // Huddle 2.0 released family routines to every household: no early-access switch is needed.
  test('every household is offered the Family switch, with no early-access switch', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');
    await addPerson(page, 'Sam');

    await routinesTab(page).click();
    await startNewRoutine(page);
    await expect(page.getByPlaceholder('Routine name (e.g. Push Day)')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Family' })).toHaveCount(1);
    await expect(page.getByRole('switch', { name: 'Timed' })).toHaveCount(1);
  });

  test('the owner shares a routine, and a member sees it locked in their Family group', async ({ page, request }) => {
    const ownerEmail = await registerHousehold(page, request, 'Nate');
    await addPerson(page, 'Sam');
    await setEarlyAccess(request, ownerEmail);
    // The app learns about early access from /me, which a reload re-asks.
    await page.reload();
    // Adding Sam switched to Sam. The routine goes in Nate's own list: one made in Sam's list would
    // be Sam's to change (RoutineService#mayChange).
    await page.locator('.app-chrome').getByRole('button', { name: 'Nate', exact: true }).click();

    await routinesTab(page).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Family Night');
    await addExerciseToRoutine(page, BENCH);
    const family = page.getByRole('switch', { name: 'Family' });
    await expect(family).not.toBeChecked();
    await family.check();
    // Self-paced: its boxes are there, and plainly optional.
    await expect(page.getByText('Sets, weight and reps (optional)')).toBeVisible();
    await page.getByRole('button', { name: `Details: ${BENCH} (1 of 1)` }).click();
    await expect(page.getByRole('group', { name: /targets/ })).toContainText('(optional)');
    await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click();
    await page.getByRole('button', { name: 'Save routine' }).click();

    // The owner's list: the routine, marked with a Family tag (no Family group).
    await expect(page.getByText('Family Night', { exact: true })).toBeVisible();
    await expect(familyTagOn(page, 'Family Night')).toBeVisible();

    // Sam signs in: the routine is on Sam's list too, managed by Nate, and Sam cannot change it.
    const sam = await addMemberLogin(page, request, ownerEmail, 'Sam');
    await loginAs(page, sam.email, sam.password);
    await routinesTab(page).click();
    await expect(page.getByText('Family Night', { exact: true })).toBeVisible();
    await expect(familyTagOn(page, 'Family Night')).toBeVisible();
    await expect(page.getByText('Managed by Nate', { exact: true })).toBeVisible();
    // Its ⋯ offers Copy to… and View progress, never Edit or Delete. Sam's targets are
    // Sam's own, so Set targets is there.
    const menu = await openRoutineMenu(page, 'Family Night');
    await expect(routineMenuItem(menu, 'View progress')).toBeVisible();
    await expect(routineMenuItem(menu, 'Edit')).toHaveCount(0);
    await expect(routineMenuItem(menu, 'Delete')).toHaveCount(0);
    await expect(routineMenuItem(menu, 'Set targets')).toBeVisible();
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    // ...but can start it, as their own run.
    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page.getByText('1 of 1', { exact: true })).toBeVisible();
  });

  test('removing the person whose list it was made in leaves a family routine for everyone else', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');
    await addPerson(page, 'Sam');
    await seedRoutine(page, request, 'Sam', 'Family Night', true);
    await seedRoutine(page, request, 'Sam', "Sam's Legs", false);
    await page.reload();
    await routinesTab(page).click();
    await expect.poll(() => routineOrder(page)).toEqual(["Sam's Legs", 'Family Night']);

    await openProfile(page);
    await (await openPersonSheet(page, 'Sam')).getByRole('button', { name: 'Remove Sam' }).click();
    const confirm = page.getByRole('dialog', { name: 'Remove Sam?' });
    await expect(confirm).toContainText('Family routines stay.');
    await confirm.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.goto('/app/routines');
    await expect.poll(() => routineOrder(page)).toEqual(['Family Night']);
  });

  test('each person puts a family routine where they like, and it moves for nobody else', async ({ page, request }) => {
    const ownerEmail = await registerHousehold(page, request, 'Nate');
    await addPerson(page, 'Sam');
    await setEarlyAccess(request, ownerEmail);
    // Each list has one routine of its own, made BEFORE the family routine, which is new to both
    // lists and so goes on top of each.
    await seedRoutine(page, request, 'Nate', "Nate's Arms", false);
    await seedRoutine(page, request, 'Sam', "Sam's Legs", false);
    await seedRoutine(page, request, 'Nate', 'Family Night', true);
    // Seeded behind the app's back: a reload refetches the routines (routine-reorder.spec.ts).
    await page.reload();

    // Adding Sam left Sam active.
    await routinesTab(page).click();
    await expect.poll(() => routineOrder(page)).toEqual(['Family Night', "Sam's Legs"]);
    await expect(familyTagOn(page, 'Family Night')).toBeVisible();

    // Sam moves it below their own routine, by keyboard (the drag is routine-reorder.spec.ts's).
    await enterReorder(page);
    await page.getByRole('button', { name: 'Reorder: Family Night (1 of 2)' }).press('ArrowDown');
    await expect(page.getByRole('button', { name: 'Reorder: Family Night (2 of 2)' })).toBeVisible();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect.poll(() => routineOrder(page)).toEqual(["Sam's Legs", 'Family Night']);

    // Kept on the server: a reload reads it back.
    await page.reload();
    await routinesTab(page).click();
    await expect.poll(() => routineOrder(page)).toEqual(["Sam's Legs", 'Family Night']);

    // Nate's list is as it was. (A person switch opens that person's last tab, so go to Routines.)
    await page.locator('.app-chrome').getByRole('button', { name: 'Nate', exact: true }).click();
    await routinesTab(page).click();
    await expect.poll(() => routineOrder(page)).toEqual(['Family Night', "Nate's Arms"]);
  });

  // Phase 2b: "Who's doing this?" ticks whoever did it last time, so a regular group is one tap.
  // The offline half, and each person's own card and position, is parity-family-start.spec.ts.
  test("last time's group is ticked the next time it starts", async ({ page, request }) => {
    const ownerEmail = await registerHousehold(page, request, 'Nate');
    await addPerson(page, 'Sam');
    await addPerson(page, 'Lily');
    await setEarlyAccess(request, ownerEmail);
    await seedRoutine(page, request, 'Nate', 'Family Night', true);
    await page.reload();
    await personPill(page, 'Nate').click();

    await routinesTab(page).click();
    await page.getByRole('button', { name: /^Start / }).click();
    let ask = page.getByRole('dialog', { name: "Who's doing this?" });
    await ask.getByRole('checkbox', { name: 'Lily' }).check();
    await ask.getByRole('button', { name: 'Start for 2' }).click();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await personPill(page, 'Lily').click();
    await expect(page.getByText('1 of 1', { exact: true })).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
    await personPill(page, 'Nate').click();

    // Both sets are in: Nate's list counts the run, and a fresh look reads last time's group. Lily's
    // set must reach the server before the reload, or the reloaded list is read without her run (on
    // lower a write takes ~800ms, and her set queues behind Nate's).
    await waitForOutboxDrain(page);
    await routinesTab(page).click();
    await expect(page.getByText(/^Done today/)).toBeVisible({ timeout: 15000 });
    // Until it is finished its card says "You're doing this now", with no Start.
    for (const name of ['Lily', 'Nate']) {
      await personPill(page, name).click();
      await page.getByRole('button', { name: 'Finish routine' }).first().click();
      await page.getByRole('dialog', { name: /^End .*workout\?$/ }).getByRole('button', { name: 'End workout' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await waitForOutboxDrain(page);
    await page.reload();
    await routinesTab(page).click();
    await page.getByRole('button', { name: /^Start / }).click();
    ask = page.getByRole('dialog', { name: "Who's doing this?" });
    await expect(ask.getByRole('checkbox', { name: 'Nate' })).toBeChecked();
    await expect(ask.getByRole('checkbox', { name: 'Lily' })).toBeChecked();
    await expect(ask.getByRole('checkbox', { name: 'Sam' })).not.toBeChecked();
    // Everyone is the rows' own state: a dash for some of them, and one tap ticks the rest.
    const all = ask.getByRole('checkbox', { name: 'Everyone' });
    await expect(all).toBeChecked({ indeterminate: true });
    await all.click();
    await expect(ask.getByRole('checkbox', { name: 'Sam' })).toBeChecked();
    await expect(ask.getByRole('button', { name: 'Start for 3' })).toBeVisible();
    await ask.getByRole('checkbox', { name: 'Sam' }).uncheck();
    await page.keyboard.press('Escape');
    await expect(ask).toBeHidden();

    // Its page says who else did it and who hasn't: "Not done yet" used to be all a trainer saw
    // about a routine a client had done (Duet, 2026-12-25).
    await routineMenuItem(await openRoutineMenu(page, 'Family Night'), 'View progress').click();
    const others = page.getByRole('region', { name: 'Who has it' });
    await expect(others.getByRole('listitem').filter({ hasText: 'Lily' })).toContainText(/Today · 1 of 1 exercise/);
    await expect(others.getByRole('listitem').filter({ hasText: 'Sam' })).toContainText('Not done yet');
  });
});
