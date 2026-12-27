import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { chooseFromRoutineMenu, routineCard } from './support/routineCards';

// Tags on a routine (V203): Huddle suggests what kind of workout it is, a person adds their own words, and the
// Routines tab shows and finds a routine by both. Reading them, and changing them on the builder's draft, is the
// same in every mode; saving the draft is online-only like any routine save, so it happens after reconnecting.

const NAME = 'Zorp Day';

const tagsRow = (page: Page) => routineBuilder(page).getByRole('button', { name: /^Tags / });

async function addTag(page: Page, name: string) {
  await tagsRow(page).click();
  const sheet = page.getByRole('dialog', { name: 'Tags' });
  await sheet.getByRole('textbox', { name: 'New tag' }).fill(name);
  await sheet.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(sheet.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('button', { name: 'Done', exact: true }).click();
}

forEachConnectivityMode<Record<string, never>>("a routine's tags read, search and change on the draft the same in every mode", {
  async setup(page, request) {
    await registerHousehold(page, request, 'Tess');
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExercisesToRoutine(page, ['Barbell Bench Press', 'Dumbbell Overhead Press']);
    await expect(tagsRow(page)).toContainText('Upper push');
    await addTag(page, 'Hotel');
    await routineBuilder(page).getByRole('button', { name: 'Save routine' }).click();
    await expect(routineCard(page, NAME)).toBeVisible();
    // Opening the editor needs a connection; the draft it starts does not.
    await chooseFromRoutineMenu(page, NAME, 'Edit');
    await page.getByRole('textbox', { name: 'Routine name' }).fill(`${NAME} 2`);
    // The builder hides the tab bar, which every mode starts from. Leaving keeps the draft.
    await page.goBack();
    await expect(page.getByRole('region', { name: 'Unsaved routine' })).toBeVisible();
    return {};
  },

  async navigate(page) {
    await page.getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: /^Continue: / }).click();
    await expect(routineBuilder(page)).toBeVisible();
  },

  async act(page) {
    await addTag(page, 'Travel');
  },

  async assert(page) {
    await expect(tagsRow(page)).toContainText('Upper push, Hotel, Travel');
    // Cancel keeps the draft; the card behind it says what was saved, and the search reads both kinds of tag.
    await routineBuilder(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    const card = routineCard(page, NAME);
    await expect(card.locator('.type-line')).toHaveText('Upper pushHotel');
    await page.getByLabel('Search routines').fill('hotel');
    await expect(card).toBeVisible();
    await page.getByLabel('Search routines').fill('upper push');
    await expect(card).toBeVisible();
    await page.getByLabel('Search routines').fill('lower body');
    await expect(card).toHaveCount(0);
    await page.getByLabel('Search routines').fill('');
    await card.getByRole('button', { name: NAME, exact: true }).click();
    await expect(page.getByRole('heading', { name: NAME, level: 1 })).toBeVisible();
    await expect(page.locator('.type-line')).toHaveText('Upper pushHotel');
    await page.getByRole('link', { name: 'Routines' }).click();
  },

  async afterReconnect(page) {
    await page.getByRole('button', { name: /^Continue: / }).click();
    await routineBuilder(page).getByRole('button', { name: 'Save', exact: true }).click();
    const card = routineCard(page, `${NAME} 2`);
    await expect(card).toBeVisible({ timeout: 15000 });
    await expect(card.locator('.type-line')).toContainText('+1');
    await card.getByRole('button', { name: `${NAME} 2`, exact: true }).click();
    await expect(page.locator('.type-line')).toHaveText('Upper pushHotelTravel');
  },
});
