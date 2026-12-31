import { test, expect, type Locator, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import {
  addExercisesToRoutine,
  dismissPrCelebration,
  logSetAt,
  logSetButton,
  pickExercise,
  prCelebration,
  routineBuilder,
  setStepperPair,
  startNewRoutine,
} from './support/exercises';
import { waitForOutboxDrain } from './support/offline';
import { numbersPage, openNumbers } from './support/timed';

// A press on Log set at `y` from its top, wherever the button is as the finger goes down.
async function pressLogSet(page: Page, y: (height: number) => number) {
  const button = (await logSetButton(page).boundingBox())!;
  await page.mouse.move(button.x + button.width / 2, button.y + y(button.height));
  await page.mouse.down();
  await page.mouse.up();
}

// Duet's Round 2, 2026-12-25: numbers typed on Log were changed without a word (1,250 was saved as 1),
// and a missed lift got "New PR!". Real keystrokes, because a refused one never reaches `change`.
test.describe('Numbers typed on Log', () => {
  test('are saved as typed, or refused with the reason', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');

    const weight = page.getByRole('textbox', { name: 'Weight (lb)' });
    const reps = page.getByRole('textbox', { name: 'Reps' });
    // The numbers are filled in once the exercise's history is read; typing before that leaves Reps blank.
    await expect(reps).toHaveValue('8');
    await weight.click();
    await weight.pressSequentially('1,250');
    await expect(weight).toHaveValue('1,250');
    await reps.click();
    await expect(weight).toHaveValue('1250');

    // A letter leaves the number there, still selected, so the next digit replaces it.
    await reps.pressSequentially('x');
    await expect(page.getByText('Numbers only')).toBeVisible();
    await expect(reps).toHaveValue('8');
    await reps.pressSequentially('5');
    await expect(page.getByText('Numbers only')).toHaveCount(0);
    await reps.pressSequentially('.');
    await expect(page.getByText('Whole numbers only')).toBeVisible();
    await expect(reps).toHaveValue('5');

    await logSetButton(page).click();
    await dismissPrCelebration(page);
    await expect(page.getByText(/1,?250 lb × 5/).first()).toBeVisible();
  });

  // Leaving the box brought in "This would be a PR" above Log set, which moved down before the click landed:
  // a tap on its upper part did nothing (offline review, 2026-12-27).
  test('a tap on Log set straight from the keys logs the set when it is a record', async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');
    await logSetAt(page, 42.5, 7);
    await dismissPrCelebration(page);
    await waitForOutboxDrain(page);

    await page.getByRole('textbox', { name: 'Weight (lb)' }).click();
    await page.keyboard.type('37.5');
    await page.getByRole('textbox', { name: 'Reps' }).click();
    await page.keyboard.type('12');
    await expect(page.getByText(/This would be an? .* PR/)).toHaveCount(0);
    const button = (await logSetButton(page).boundingBox())!;
    await page.mouse.move(button.x + button.width / 2, button.y + 8);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.locator('#main-content').getByText('37.5 lb × 12', { exact: true })).toBeVisible();
  });

  // Typed before last time had loaded, the weight left Reps at a dash for good and Log set saved 8.
  test('a weight typed before last time has loaded never logs reps that are not on screen', async ({ page, request }) => {
    // Both places last time comes from: the exercise's summary, and History. Held from the start, so
    // nothing on the device has the answer either.
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/api\/people\/.*\/(summary|history)\b/, async (route) => { await held; await route.fallback(); });
    await registerHousehold(page, request, 'Casey', { throughScreens: true });
    await pickExercise(page, 'Barbell Bench Press');
    const weight = page.getByRole('textbox', { name: 'Weight (lb)' });
    await weight.fill('140');
    await weight.press('Enter');
    await expect(weight).toHaveValue('140');
    await expect(page.getByRole('button', { name: 'Log set' })).toBeDisabled();
    release();
    await expect(page.getByRole('textbox', { name: 'Reps' })).toHaveValue('8');
    await expect(weight).toHaveValue('140');
    await logSetButton(page).click();
    await dismissPrCelebration(page);
    await expect(page.getByText('140 lb × 8').first()).toBeVisible();
  });

  // The placeholders above the button went away when the summary answered, on an exercise never logged, and
  // the button moved up 97px under the tap (nightly, 2026-12-27).
  test('Log set stays put while a new exercise finishes loading, and a tap on it counts', async ({ page, request }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/api\/people\/.*\/summary\b/, async (route) => { await held; await route.fallback(); });
    await registerHousehold(page, request, 'Casey', { throughScreens: true });
    await pickExercise(page, 'Push-up');
    // Filled in from this device's History, so the set can be logged before the summary answers.
    await expect(page.getByRole('textbox', { name: 'Reps' })).toHaveValue('8');
    const before = (await logSetButton(page).boundingBox())!;
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
    await page.mouse.down();
    const answered = page.waitForResponse(/\/summary\b/);
    release();
    await answered;
    await expect(page.locator('.log-entry-card[data-ready="true"]')).toBeVisible();
    // Within 5px: a pressed button shrinks a little.
    expect((await logSetButton(page).boundingBox())!.y).toBeCloseTo(before.y, -1);
    await page.mouse.up();
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
  });

  // "Whole numbers only" goes as the box is left, and "Up to 9,999.99" comes: either moved Log set 25px
  // between the finger's down and up, and a tap near its edge did nothing (2026-12-28).
  test('a note under a number neither comes nor goes during the tap on Log set', async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');
    const weight = page.getByRole('textbox', { name: 'Weight (lb)' });
    const reps = page.getByRole('textbox', { name: 'Reps' });
    await expect(reps).toHaveValue('8');
    await weight.fill('40');
    await reps.click();
    await page.keyboard.type('5.');
    await expect(page.getByText('Whole numbers only')).toBeVisible();
    await pressLogSet(page, (height) => height - 8);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
    await expect(page.getByText('Whole numbers only')).toHaveCount(0);

    await weight.click();
    await page.keyboard.type('12000');
    await pressLogSet(page, () => 8);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 2', { exact: true })).toBeVisible();
    await expect(page.getByText('Up to 9,999.99')).toBeVisible();
  });

  // Safari sends no click when what was pressed is gone by the time the finger lifts, and the button's own
  // "Set 2 logged" goes after a second (saved-numbers.spec.ts, once in WebKit, 2026-12-28).
  test('a tap as the button stops saying the last set was logged counts', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');
    await logSetAt(page, 40, 5);
    await dismissPrCelebration(page);
    await logSetButton(page).click();
    const said = page.locator('[data-words="Set 2 logged"]');
    await expect(said).toBeAttached();
    await logSetButton(page).click({ trial: true });
    const button = (await logSetButton(page).boundingBox())!;
    await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
    await page.mouse.down();
    expect(await said.count(), 'pressed while it still said so').toBe(1);
    await expect(said).toHaveCount(0);
    await page.mouse.up();
    await expect(page.getByText('Set 3', { exact: true })).toBeVisible();
    await waitForOutboxDrain(page);
    await expect(page.getByText('Set 4', { exact: true })).toHaveCount(0);
  });

  test('typing over a number that was just tapped replaces it', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');
    const reps = page.getByRole('textbox', { name: 'Reps' });
    await expect(reps).toHaveValue('8');
    await reps.click();
    await reps.pressSequentially('5');
    await expect(reps).toHaveValue('5');
  });

  // The regression run on lower, 2026-12-26: 100 typed over a 95 saved 9105 lb.
  test('typing over a number replaces it in the routine builder and in a timed review too', async ({ page, request }) => {
    const replaces = async (box: Locator) => {
      await box.fill('95');
      await box.blur();
      await box.click();
      await box.pressSequentially('100');
      await expect(box).toHaveValue('100');
    };
    const email = await registerHousehold(page, request, 'Casey');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill('Zorp Typing');
    await addExercisesToRoutine(page, ['Plank', 'Barbell Bench Press']);
    await builder.getByRole('switch', { name: 'Timed' }).check();
    await builder.getByRole('button', { name: /^Details: Barbell Bench Press/ }).click();
    const details = page.getByRole('dialog', { name: 'Barbell Bench Press' });
    await details.getByRole('button', { name: /^Add your targets/ }).click();
    await replaces(details.getByLabel(/^Target weight/));
    await replaces(details.getByLabel(/^Target reps/));
    await details.getByRole('button', { name: 'Done', exact: true }).click();
    await builder.getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);

    await page.getByRole('button', { name: /^Start / }).click();
    // Past the hold's first five seconds, so there is something to review, with the bench not reached.
    const player = page.getByRole('region', { name: 'Routine player' });
    await expect(player.getByRole('heading', { name: 'Plank' })).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(6_000);
    await player.getByRole('button', { name: 'End', exact: true }).click();
    await page.getByRole('dialog', { name: 'End Zorp Typing?' }).getByRole('button', { name: 'End' }).click();
    await openNumbers(page);
    await numbersPage(page).getByRole('button', { name: /^Barbell Bench Press, Skipped/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Barbell Bench Press' });
    await sheet.getByRole('button', { name: 'Save this after all' }).click();
    await replaces(sheet.getByRole('textbox', { name: /^Weight/ }));
    await replaces(sheet.getByRole('textbox', { name: /^Reps/ }));
  });

  test('a lift of 0 reps stays in the list and is never a record', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');
    await logSetAt(page, 135, 5);

    await setStepperPair(page, 1000, 0);
    await expect(page.getByText(/This would be/)).toHaveCount(0);
    await logSetButton(page).click();
    await expect(page.getByText('Set 2', { exact: true })).toBeVisible();
    await expect(prCelebration(page)).toHaveCount(0);
    await waitForOutboxDrain(page);
    await expect(prCelebration(page)).toHaveCount(0);

    await page.getByRole('link', { name: 'PRs' }).click();
    await expect(page.getByText(/135 lb/).first()).toBeVisible();
    await expect(page.getByText(/1,?000/)).toHaveCount(0);
  });
});
