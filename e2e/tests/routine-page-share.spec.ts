import { type APIRequestContext, type Browser, expect, test } from '@playwright/test';
import { registerHousehold, setBillingPlan } from './support/auth';
import { addExercisesToRoutine, addExerciseToRoutine, startNewRoutine } from './support/exercises';
import { goHardOffline, goOnline } from './support/offline';
import { addPerson, switchToPerson } from './support/people';
import { chooseFromRoutineMenu, routineCard } from './support/routineCards';

// Share on a routine's own page (Nate, Dec 23), as well as in the card's ⋯ menu: the same sheet, the
// same link, and the same Stop sharing. The page itself opens offline (parity-routine-page), where
// Share is greyed out, being online-only.
const NAME = 'Zorp Page Share';

test('a routine is shared, and unshared, from its own page, with the same link as the menu', async ({ page, request, browser }) => {
  await registerHousehold(page, request, 'Pat');
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExerciseToRoutine(page, 'Barbell Bench Press');
  await page.getByRole('button', { name: 'Save routine' }).click();
  await routineCard(page, NAME).getByText(NAME, { exact: true }).click();
  await expect(page).toHaveURL(/\/app\/routines\/\d+$/);

  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: `Share ${NAME}` });
  const link = sheet.getByLabel('Routine link');
  await expect(link).toHaveText(/\/r\/[A-Za-z0-9]{10}$/);
  const url = await link.textContent();
  await sheet.getByRole('button', { name: 'Close' }).click();

  // Shared now, so the page says so, and offline it can't be pressed.
  const again = page.getByRole('button', { name: 'Share link', exact: true });
  await expect(again).toBeEnabled();
  await goHardOffline(page);
  await expect(again).toBeDisabled();
  await goOnline(page);
  await expect(again).toBeEnabled();

  await page.getByRole('button', { name: '← Routines' }).click();
  await chooseFromRoutineMenu(page, NAME, 'Share link\u2026');
  await expect(link).toHaveText(url!);
  await sheet.getByRole('button', { name: 'Close' }).click();

  await routineCard(page, NAME).getByText(NAME, { exact: true }).click();
  await again.click();
  await sheet.getByRole('button', { name: 'Stop sharing' }).click();
  await expect(page.getByText('Link turned off')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toBeVisible();

  // Whoever still has the old link is told, and has a way on instead of a dead end (Nate, 2026-12-26).
  const visitor = await browser.newContext({ baseURL: new URL(page.url()).origin, viewport: { width: 320, height: 568 } });
  const old = await visitor.newPage();
  await old.goto(url!.match(/\/r\/\w+$/)![0]);
  await expect(old.getByText("This link isn't active")).toBeVisible();
  await expect(old.getByRole('heading', { name: 'What is Huddle?' })).toBeVisible();
  expect(await old.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await old.getByRole('button', { name: 'Start free' }).click();
  await expect(old).toHaveURL(/\/register$/);
  await visitor.close();
});

// The message sat on top of Start and Edit, which a phone keeps in a bar at the bottom (Duet, 2026-12-25).
test("a message on a routine's page leaves Start and Edit uncovered on a phone", async ({ page, request }) => {
  // Short enough that the bar sticks to the bottom, as it does under a routine of a few exercises.
  await page.setViewportSize({ width: 390, height: 440 });
  await registerHousehold(page, request, 'Pat');
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExerciseToRoutine(page, 'Barbell Bench Press');
  await page.getByRole('button', { name: 'Save routine' }).click();
  await routineCard(page, NAME).getByText(NAME, { exact: true }).click();
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Stop sharing' }).click();

  const toast = page.getByText('Link turned off', { exact: true });
  await expect(toast).toBeVisible();
  const bar = (await page.locator('.routine-page-bar').boundingBox())!;
  await expect
    .poll(async () => {
      const box = await toast.boundingBox();
      return box ? box.y + box.height : Infinity;
    })
    .toBeLessThanOrEqual(bar.y);
});

// Four pictures at their full size are wider than the cover on a 320px phone, and the last stuck out of it.
test('the pictures on a shared routine stay inside its cover, all the same size', async ({ page, request, browser }) => {
  await registerHousehold(page, request, 'Pat');
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  await page.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExercisesToRoutine(page, ['Barbell Bench Press', 'Barbell Back Squat', 'Romanian Deadlift', 'Leg Press', 'Plank']);
  await page.getByRole('button', { name: 'Save routine' }).click();
  await chooseFromRoutineMenu(page, NAME, 'Share\u2026');
  const link = page.getByRole('dialog', { name: `Share ${NAME}` }).getByLabel('Routine link');
  await expect(link).toHaveText(/\/r\/[A-Za-z0-9]{10}$/);
  const path = (await link.textContent())!.match(/\/r\/\w+$/)![0];

  const context = await browser.newContext({ baseURL: new URL(page.url()).origin, viewport: { width: 320, height: 568 } });
  const visitor = await context.newPage();
  await visitor.goto(path);
  const pictures = visitor.locator('.shared-cover .routine-drawing');
  await expect(pictures).toHaveCount(4);
  for (const width of [320, 344, 360, 402]) {
    await visitor.setViewportSize({ width, height: 700 });
    const cover = (await visitor.locator('.shared-cover').boundingBox())!;
    const boxes = await pictures.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map(({ right, width: w, height }) => ({ right, w, height })));
    for (const box of boxes) {
      expect(box.right).toBeLessThanOrEqual(cover.x + cover.width - 15);
      expect(box.w).toBeCloseTo(boxes[0].w, 0);
      expect(box.height).toBeCloseTo(box.w, 0);
    }
    if (width === 402) expect(boxes[0].w).toBe(64);
  }
  await context.close();
});

// The link of a routine Pat made on another device, with one exercise.
async function linkFromPat(browser: Browser, request: APIRequestContext, origin: string) {
  const device = await browser.newContext({ baseURL: origin });
  const sharer = await device.newPage();
  await registerHousehold(sharer, request, 'Pat');
  await sharer.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(sharer);
  await sharer.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExerciseToRoutine(sharer, 'Barbell Bench Press');
  await sharer.getByRole('button', { name: 'Save routine' }).click();
  await routineCard(sharer, NAME).getByText(NAME, { exact: true }).click();
  await sharer.getByRole('button', { name: 'Share', exact: true }).click();
  const link = sharer.getByRole('dialog', { name: `Share ${NAME}` }).getByLabel('Routine link');
  await expect(link).toHaveText(/\/r\/[A-Za-z0-9]{10}$/);
  const path = (await link.textContent())!.match(/\/r\/\w+$/)![0];
  await device.close();
  return path;
}

// Nate, 2026-12-29: no "who is it for". Whoever is selected at the top is who it goes to, and one tap right after
// puts it on everyone's list.
test('adding a shared routine for later goes to the person at the top, and to the family in one more tap', async ({ page, request, browser }) => {
  const email = await registerHousehold(page, request, 'Maya');
  await setBillingPlan(request, email, 'PLUS');
  await page.reload();
  await addPerson(page, 'Chris');

  const path = await linkFromPat(browser, request, new URL(page.url()).origin);

  await page.goto(path);
  await switchToPerson(page, 'Maya');
  await expect(page.getByRole('button', { name: 'Add to Maya’s routines' })).toBeVisible();
  // Picking Chris stays on the routine, and the button follows.
  await switchToPerson(page, 'Chris');
  await expect(page).toHaveURL(/\/app\/shared\//);
  await page.getByRole('button', { name: 'Add to Chris’s routines' }).click();
  await expect(page).toHaveURL(/\/app\/routines\/\d+$/);

  await page.getByRole('button', { name: 'Share with family' }).click();
  await expect(page.getByText('On everyone’s list')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('Doing it together?')).toBeVisible();
  await page.getByRole('button', { name: 'Share with family' }).click();
  await expect(page.getByText('On everyone’s list')).toBeVisible();

  // On Maya's list too, and only the page just added says any of this.
  await switchToPerson(page, 'Maya');
  await page.getByRole('link', { name: 'Routines' }).click();
  await routineCard(page, NAME).getByText(NAME, { exact: true }).click();
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
  await expect(page.getByText('On everyone’s list')).toHaveCount(0);
});

// Nate, 2026-12-30: "tap Start, tick who's in, go".
test('a shared routine starts in one tap alone, and with who is in ticked for two', async ({ page, request, browser }) => {
  const email = await registerHousehold(page, request, 'Maya');
  await setBillingPlan(request, email, 'PLUS');
  await page.reload();
  const path = await linkFromPat(browser, request, new URL(page.url()).origin);
  const start = page.getByRole('button', { name: `Start ${NAME}` });

  // Alone: saved, and on its first exercise.
  await page.goto(path);
  await start.click();
  await expect(page).toHaveURL(/\/app\/log\/exercise\/\d+$/);
  await expect(page.getByText(`Saved ${NAME} to your routines`)).toBeVisible();
  // Back is the copy, never the page it was started from.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/routines\/\d+$/);

  // Two people, and one Maya doesn't have yet.
  const second = await linkFromPat(browser, request, new URL(page.url()).origin);
  await addPerson(page, 'Chris');
  await page.goto(second);
  await start.click();
  const who = page.getByRole('dialog', { name: "Who's doing this?" });
  await who.getByRole('checkbox', { name: 'Maya' }).check();
  await who.getByRole('checkbox', { name: 'Chris' }).check();
  await expect(who).toContainText('Saved to everyone’s routines.');
  await who.getByRole('button', { name: 'Start for 2' }).click();
  await expect(page).toHaveURL(/\/app\/log\/exercise\/\d+$/);
  for (const name of ['Maya', 'Chris']) {
    await switchToPerson(page, name);
    await expect(page.getByRole('button', { name: 'End routine' })).toBeVisible();
  }
});
