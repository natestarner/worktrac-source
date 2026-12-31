import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addOwnExercise, pickExercise } from './support/exercises';
import { openPersonSheet } from './support/peopleList';
import { openAppSetting } from './support/appSettings';
import { leaveAccountPages } from './support/accountPages';

// App Settings and Profile are both reached via the account-holder dropdown in the
// header, not a tab -- scope to .account-menu (the only button living there) rather than
// matching on the primary account holder's name, which varies per test.
// App settings is a list with a page per setting since Duet loop 5 (N14).
async function openAppSettings(page, setting: string) {
  await leaveAccountPages(page);
  await openAppSetting(page, setting);
}

// People management (edit/remove) lives on Profile, not App Settings.
async function openProfile(page) {
  await leaveAccountPages(page);
  await page.locator('.account-menu').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Profile' }).click();
}


// Exercises are managed on the exercise screen now (create via the Log picker's "+ Add your
// own exercise"; rename/delete/setup-fields via the sliders "Customize this exercise" modal).
// App Settings only keeps units, the household's shared tag manager, and data export.
test.describe('App Settings', () => {
  test('add a tag, create a custom exercise, add and remove a person, switch units', async ({ page, request }) => {
    await registerHousehold(page, request, 'Alex');

    // Custom exercises are created from the Log picker now, not App Settings. The name must not be
    // one the seeded library already carries ('Sled Push' was, as a TIMED exercise): adding a name
    // that already exists now resolves to the existing one, or gets a "(Reps)" suffix when only the
    // measure differs -- so a colliding fixture name silently stops testing "created by you".
    await addOwnExercise(page, 'Yoke Carry Press');
    await expect(page.getByText('Yoke Carry Press', { exact: true })).toBeVisible();

    await openAppSettings(page, 'Tags');

    // Tags are managed here.
    await page.getByPlaceholder('New tag name').fill('Conditioning');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('Conditioning')).toBeVisible();

    // Add a second person from the pill bar, then remove them from Profile.
    await leaveAccountPages(page);
    await page.getByRole('button', { name: '+ Add person' }).click();
    await page.getByPlaceholder('Name', { exact: true }).fill('Sam');
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    // Scope to the person pill bar: /Sam/ unscoped also matches the "Rest timer On/Off for Sam"
    // buttons on the Settings page, a strict-mode collision that flakes under parallel workers.
    await leaveAccountPages(page);
    await expect(page.locator('.person-pill-scroll').getByRole('button', { name: /Sam/ })).toBeVisible();

    await openProfile(page);
    await (await openPersonSheet(page, 'Sam')).getByRole('button', { name: 'Remove Sam' }).click();
    await page.getByRole('dialog', { name: 'Remove Sam?' }).getByRole('button', { name: 'Remove' }).click();
    await leaveAccountPages(page);
    await expect(page.locator('.person-pill-scroll').getByRole('button', { name: /Sam/ })).toHaveCount(0);

    // Switch default unit to kg.
    await openAppSettings(page, 'Units');
    await page.getByRole('button', { name: 'kg', exact: true }).click();
    await expect(page.getByText(/Default unit for new sets/)).toBeVisible();
  });

  test('deletions show the right confirmation wording', async ({ page, request }) => {
    await registerHousehold(page, request, 'Riley');

    // Your own exercise: delete lives in its Customize modal, and the confirm keeps logged sets.
    // Name deliberately absent from the seeded library -- see the note in the test above.
    await addOwnExercise(page, 'Yoke Carry Press');
    await page.getByRole('button', { name: 'Customize this exercise' }).click();
    await expect(page.getByRole('dialog').getByText('Created by you')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete this exercise' }).click();
    await expect(page.getByRole('heading', { name: 'Delete "Yoke Carry Press"?' })).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText('Sets already logged for it are kept, but it will no longer appear in your exercise list.');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

    // A preloaded (system) exercise is immutable: its Customize modal is badged as preloaded
    // and offers no delete.
    await page.getByRole('button', { name: '← Log' }).click();
    await pickExercise(page, 'Barbell Bench Press');
    await page.getByRole('button', { name: 'Customize this exercise' }).click();
    await expect(page.getByRole('dialog').getByText('Comes with Huddle')).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Delete this exercise' })).toHaveCount(0);
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();

    // Tag delete confirm text (App Settings).
    await openAppSettings(page, 'Tags');
    await page.getByPlaceholder('New tag name').fill('Mobility');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('Mobility')).toBeVisible();
    await page.getByRole('button', { name: 'Delete tag Mobility', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Delete tag "Mobility"?' })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Mobility')).toHaveCount(0);

    // Person removal confirm text is explicit about what the cascade deletes.
    await leaveAccountPages(page);
    await page.getByRole('button', { name: '+ Add person' }).click();
    await page.getByPlaceholder('Name', { exact: true }).fill('Sam');
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    await leaveAccountPages(page);
    await openProfile(page);
    // In Sam's sheet, apart from the login controls -- the one remove there that deletes data.
    await (await openPersonSheet(page, 'Sam')).getByRole('button', { name: 'Remove Sam' }).click();
    await expect(page.getByRole('heading', { name: 'Remove Sam?' })).toBeVisible();
    const confirm = page.getByRole('dialog', { name: 'Remove Sam?' });
    await expect(confirm).toContainText('This permanently deletes all of their workouts, their own routines and their setup values.');
    await confirm.getByRole('button', { name: 'Remove' }).click();
    // Scoped to .person-pill-scroll (the pills, not the bar, which on a phone also holds the
    // account button) for the same reason as the earlier /Sam/ checks in this file: an
    // unscoped match can also catch the account-holder dropdown trigger or a per-person
    // settings control showing the same name elsewhere on screen.
    await leaveAccountPages(page);
    await expect(page.locator('.person-pill-scroll').getByRole('button', { name: /Sam/ })).toHaveCount(0);
  });

  test('a custom setup field lets each person set their own value for it', async ({ page, request }) => {
    await registerHousehold(page, request, 'Morgan');

    // Add a custom setup field to an exercise via its Customize modal.
    await addOwnExercise(page, 'Cable Row');
    await page.getByRole('button', { name: 'Customize this exercise' }).click();
    await page.getByPlaceholder('Add a field (e.g. seat height)').fill('Seat position');
    // The dialog now has two "Add" buttons (tags + setup fields), so submit via the field
    // input's Enter handler rather than an ambiguous button click.
    await page.getByPlaceholder('Add a field (e.g. seat height)').press('Enter');
    // The added field appears as a row with a "Remove Seat position" control.
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Remove Seat position' })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();

    // The field shows as a per-person "Seat position: set" pill on the detail screen.
    await page.getByRole('button', { name: /Seat position: set/ }).click();
    await page.getByPlaceholder('e.g. 5').fill('7');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: 'Seat position: 7' })).toBeVisible();

    // Removing the field via Customize removes its pill from the exercise.
    await page.getByRole('button', { name: 'Customize this exercise' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove Seat position' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('button', { name: /Seat position/ })).toHaveCount(0);
  });
});
