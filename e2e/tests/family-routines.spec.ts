import { expect, Page, test } from '@playwright/test';
import { addMemberLogin, loginAs, registerHousehold, setEarlyAccess } from './support/auth';
import { addExerciseToRoutine } from './support/exercises';

// Family routines (phase 2a): one routine shared with the household, behind a per-household early
// access switch. FamilyRoutineTest covers every status code; what only a browser can prove is that
// the switch appears only where it may, that saving it puts the routine in everyone's Family group,
// and that a member who doesn't manage it sees it locked -- startable, with no way to change it and
// (on a routine that isn't timed) no target fields. The offline half is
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

    // The owner's list: a Family group at the top, holding the routine.
    await expect(page.locator('.routines-group-label', { hasText: 'Family' })).toBeVisible();
    await expect(page.getByText('Family Night', { exact: true })).toBeVisible();

    // Sam signs in: the routine is on Sam's list too, managed by Nate, and Sam cannot change it.
    const sam = await addMemberLogin(page, request, ownerEmail, 'Sam');
    await loginAs(page, sam.email, sam.password);
    await routinesTab(page).click();
    await expect(page.locator('.routines-group-label', { hasText: 'Family' })).toBeVisible();
    await expect(page.getByText('Family Night', { exact: true })).toBeVisible();
    await expect(page.getByText('Managed by Nate', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Set targets', exact: true })).toHaveCount(0);

    // ...but can start it, as their own run.
    await page.getByRole('button', { name: 'Start routine' }).click();
    await expect(page.getByText('1 of 1')).toBeVisible();
  });
});
