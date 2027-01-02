import { expect, type Locator, type Page } from '@playwright/test';

// The routine cards (the routines list hand-off, loop 1, Dec 20, 2026). Each card's name is a button
// that opens the routine's page, Start is "Start <name>", and ⋯ ("More: <name>") opens a sheet with
// Copy to… (with other people), Duplicate, Add to a program, Edit (or Set targets), View progress and Delete. Sort ("Sort: <choice>") opens a sheet with
// the three orders and "Reorder routines".

// One routine's card, found by its exact name.
export function routineCard(page: Page, name: string): Locator {
  return page
    .getByTestId('routine-card')
    .filter({ has: page.getByRole('button', { name, exact: true }) });
}

// The cards' names, in the order drawn. Poll it: a saved order refetches, so the list redraws a beat
// after Done.
export function routineNames(page: Page): Promise<string[]> {
  return page.locator('[data-testid="routine-card"] .routine-card-open').allTextContents();
}

// Opens a routine's ⋯ sheet and returns its options.
export async function openRoutineMenu(page: Page, name: string): Promise<Locator> {
  await page.getByRole('button', { name: `More: ${name}`, exact: true }).click();
  const menu = page.getByRole('group', { name: `Options for ${name}`, exact: true });
  await expect(menu).toBeVisible();
  return menu;
}

// One option in a routine's ⋯ sheet. A disabled option carries its reason inside the button, so its
// name starts with the label rather than equalling it.
export function routineMenuItem(menu: Locator, label: string): Locator {
  return menu.getByRole('button', { name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) });
}

// Picks one option from a routine's ⋯ sheet.
export async function chooseFromRoutineMenu(page: Page, name: string, label: string): Promise<void> {
  const menu = await openRoutineMenu(page, name);
  await routineMenuItem(menu, label).click();
}

// Opens the sort sheet.
export async function openRoutineSort(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: /^Sort: / }).click();
  const sheet = page.getByRole('dialog', { name: 'Sort routines' });
  await expect(sheet).toBeVisible();
  return sheet;
}

// "Reorder routines", in the sort sheet.
export async function reorderRoutinesButton(page: Page): Promise<Locator> {
  const sheet = await openRoutineSort(page);
  return sheet.getByRole('button', { name: /^Reorder routines/ });
}

// Enters the reorder mode through the sort sheet.
export async function enterReorder(page: Page): Promise<void> {
  await (await reorderRoutinesButton(page)).click();
}
