import { expect, test, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { chooseFromRoutineMenu, routineCard } from './support/routineCards';

const NAME = 'Zorp Day';

async function openTags(page: Page) {
  await routineBuilder(page).getByRole('button', { name: /^Tags / }).click();
  return page.getByRole('dialog', { name: 'Tags' });
}

async function newTag(page: Page, name: string) {
  const sheet = page.getByRole('dialog', { name: 'Tags' });
  await sheet.getByRole('textbox', { name: 'New tag' }).fill(name);
  await sheet.getByRole('button', { name: 'Add', exact: true }).click();
}

// The household's own words never leave it: a link, and the copy somebody adds from it, carry only Huddle's
// workout types (RoutineTags.java).
test('a shared link shows the workout types and never a tag of your own', async ({ page, request, browser }) => {
  await registerHousehold(page, request, 'Pat');
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExercisesToRoutine(page, ['Barbell Bench Press', 'Barbell Row', 'Barbell Back Squat']);
  const sheet = await openTags(page);
  await expect(sheet.getByRole('button', { name: 'Full body Suggested' })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('button', { name: 'HIIT', exact: true }).click();
  await newTag(page, 'Private words');
  await sheet.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Save routine' }).click();
  await chooseFromRoutineMenu(page, NAME, 'Share\u2026');
  const link = page.getByRole('dialog', { name: `Share ${NAME}` }).getByLabel('Routine link');
  await expect(link).toHaveText(/\/r\/[A-Za-z0-9]{10}$/);
  const code = (await link.textContent())!.trim().slice(-10);

  const device = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const visitor = await device.newPage();
  await visitor.goto(`/r/${code}`);
  await expect(visitor.getByRole('heading', { name: NAME })).toBeVisible();
  await expect(visitor.locator('.type-line')).toHaveText('Full bodyHIITShared by Pat');
  await expect(visitor.getByText('Private words')).toHaveCount(0);
  await device.close();
});

// Deleting a tag in App settings takes it off the routines that had it.
test('a tag deleted in App settings comes off its routine', async ({ page, request }) => {
  await registerHousehold(page, request, 'Pat');
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExercisesToRoutine(page, ['Plank']);
  const sheet = await openTags(page);
  await newTag(page, 'Hotel');
  await sheet.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Save routine' }).click();
  await expect(routineCard(page, NAME).locator('.type-line')).toHaveText('CoreHotel');

  await page.locator('.account-menu').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'App settings' }).click();
  await page.getByRole('link', { name: /^Tags/ }).or(page.getByRole('button', { name: /^Tags/ })).click();
  await page.getByRole('button', { name: 'Delete tag Hotel' }).click();
  await expect(page.getByText("It will be removed from every exercise and routine it's applied to.")).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Delete tag Hotel' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Routines' }).click();
  await expect(routineCard(page, NAME).locator('.type-line')).toHaveText('Core');
});

// Pixels jsdom cannot see: on a small phone the workout type is never cut short, whatever sits beside it, and a
// long tag of someone's own never pushes the card, the page or the sheet wider than the screen.
test('the type line fits a small phone, with the type whole', async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await registerHousehold(page, request, 'Pat');
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExercisesToRoutine(page, ['Barbell Bench Press', 'Barbell Row', 'Barbell Back Squat']);
  const sheet = await openTags(page);
  await newTag(page, 'Averyveryveryverylongtagofsomeonesown and then some more of it');
  await newTag(page, 'Hotel');
  const wider = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  for (const width of [320, 360, 393]) {
    await page.setViewportSize({ width, height: 700 });
    expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  }
  await sheet.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Save routine' }).click();
  const type = routineCard(page, NAME).locator('.type-line-type');
  for (const width of [320, 360, 393]) {
    await page.setViewportSize({ width, height: 700 });
    await expect(type).toHaveText('Full body');
    expect(await type.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect(await wider()).toBeLessThanOrEqual(0);
  }
  await routineCard(page, NAME).getByRole('button', { name: NAME, exact: true }).click();
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.locator('.type-line--page')).toBeVisible();
  expect(await wider()).toBeLessThanOrEqual(0);
});
