import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { addMemberLogin, loginAs, registerHousehold, setEarlyAccess } from './support/auth';
import { addExerciseToRoutine } from './support/exercises';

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

function routinesTab(page: Page) {
  return page.getByLabel('Sections').getByRole('link', { name: 'Routines' });
}

// The Family tag on one routine's card.
function familyTagOn(page: Page, name: string) {
  return page.locator('.routine-card-title', { hasText: name }).locator('.routine-tag', { hasText: 'Family' });
}

// The routine cards' names, in the order drawn. Polled by callers: a saved order refetches, so the
// list re-draws a beat after Done (routine-reorder.spec.ts says why a one-shot read is wrong).
async function routineOrder(page: Page) {
  return page.locator('.routine-card-title > span:first-child').allTextContents();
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
  test('a household without early access is offered no Family switch', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');
    await addPerson(page, 'Sam');

    await routinesTab(page).click();
    await page.getByRole('button', { name: 'New routine' }).click();
    await expect(page.getByPlaceholder('Routine name (e.g. Push Day)')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Family' })).toHaveCount(0);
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
    await page.getByRole('button', { name: 'New routine' }).click();
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Family Night');
    await addExerciseToRoutine(page, BENCH);
    const family = page.getByRole('checkbox', { name: 'Family' });
    await expect(family).not.toBeChecked();
    await family.check();
    // Targets show only on a timed routine, and none is yet.
    await page.getByRole('button', { name: `Details: ${BENCH} (1 of 1)` }).click();
    await expect(page.getByRole('group', { name: /targets/ })).toHaveCount(0);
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
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Set targets', exact: true })).toHaveCount(0);

    // ...but can start it, as their own run.
    await page.getByRole('button', { name: 'Start routine' }).click();
    await expect(page.getByText('1 of 1')).toBeVisible();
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
    await page.getByRole('button', { name: 'Reorder routines' }).click();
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
});
