import { test, expect, type Locator, type Page } from '@playwright/test';
import { registerHousehold, setBillingPlan, setEarlyAccess } from './support/auth';
import { openBodyWeight, turnOnBodyWeight } from './support/bodyWeight';
import { householdWithProgram } from './support/programs';
import {
  addedWeightField,
  addExercisesToRoutine,
  dismissPrCelebration,
  logSetButton,
  pickExercise,
  routineBuilder,
  setHoldSeconds,
  showMyPrograms,
  startNewRoutine,
} from './support/exercises';
import { closeNumbers, finishRoutine, numbersPage, openNumbers } from './support/timed';

// Every box a number goes in, and the one promise they all make: what is saved is what the box shows
// (Nate, 2026-12-26: "how is it possible that a set can be saved with the wrong numbers?"). Real keystrokes
// into each box, then the request itself is compared with the text that was on screen when it was sent.
// frontend/src/utils/numberBoxes.test.js fails when a box is added that isn't here. The Watch's own is
// frontend/ios/App/WatchTests/main.swift.

// Whatever the box ends up showing is right as long as that is what is sent: some of these are refused in part.
const WEIGHTS = ['62.5', '62,5', '1,250', '0', '7x5', '10.129', '99999'];
const WHOLE = ['7', '12', '5.5', '0', '1000'];

// Tapped and typed over, then left, as a thumb does it.
async function type(box: Locator, text: string) {
  await box.click();
  await box.pressSequentially(text);
  await box.blur();
}

// As a person reads it: "1,250" is a thousand and more, "62,5" is sixty-two and a half.
const shown = async (box: Locator) => {
  const text = await box.inputValue();
  return Number(/,\d{3}/.test(text) ? text.replaceAll(',', '') : text.replace(',', '.'));
};
const seconds = async (box: Locator) => {
  const [minutes, rest] = (await box.inputValue()).split(':').map(Number);
  return minutes * 60 + rest;
};

async function sent(page: Page, method: string, path: RegExp, act: () => Promise<void>) {
  const request = page.waitForRequest((r) => r.method() === method && path.test(new URL(r.url()).pathname));
  await act();
  return (await request).postDataJSON();
}

const logs = (page: Page) => sent(page, 'POST', /\/live-sets$/, () => logSetButton(page).click());
const corrects = (page: Page, sheet: Locator) =>
  sent(page, 'PATCH', /\/api\/sets\/\d+$/, () => sheet.getByRole('button', { name: 'Save' }).click());

async function openEdit(page: Page) {
  const edit = page.getByRole('button', { name: 'Edit', exact: true }).first();
  await expect(edit).toBeEnabled();
  await edit.click();
  return page.getByRole('dialog', { name: 'Edit set' });
}

test.describe('What a number box shows is what is saved', () => {
  test('weight and reps, on Log and in Edit set', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');
    const weight = page.getByRole('textbox', { name: 'Weight (lb)' });
    const reps = page.getByRole('textbox', { name: 'Reps' });
    await expect(reps).toHaveValue('8');
    for (const [i, text] of WEIGHTS.entries()) {
      await type(weight, text);
      await type(reps, WHOLE[i % WHOLE.length]);
      const screen = { weight: await shown(weight), reps: await shown(reps) };
      expect(await logs(page)).toMatchObject(screen);
      await expect(page.getByText(`Set ${i + 1}`, { exact: true })).toBeVisible();
      await dismissPrCelebration(page);
    }
    // Straight from typing to the button, with no stop in between.
    await weight.click();
    await weight.pressSequentially('88.5');
    expect(await logs(page)).toMatchObject({ weight: 88.5 });
    await dismissPrCelebration(page);

    for (const [i, text] of WEIGHTS.entries()) {
      const sheet = await openEdit(page);
      const boxes = { weight: sheet.getByRole('textbox', { name: 'Weight (lb)' }), reps: sheet.getByRole('textbox', { name: 'Reps' }) };
      await type(boxes.weight, text);
      await type(boxes.reps, WHOLE[i % WHOLE.length]);
      const screen = { weight: await shown(boxes.weight), reps: await shown(boxes.reps) };
      expect(await corrects(page, sheet)).toMatchObject(screen);
      await expect(sheet).toBeHidden();
    }
  });

  // An emptied box saved 0 without a word.
  test('an emptied weight or reps asks for its number, on Log and in Edit set', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');
    const posts: string[] = [];
    page.on('request', (r) => {
      if (/\/(live-sets|sets\/\d+)$/.test(new URL(r.url()).pathname) && r.method() !== 'GET') posts.push(r.method());
    });
    const reps = page.getByRole('textbox', { name: 'Reps' });
    await expect(reps).toHaveValue('8');
    await type(page.getByRole('textbox', { name: 'Weight (lb)' }), '95');

    const asks = async (where: Page | Locator, save: string) => {
      for (const [name, ask, value] of [['Weight (lb)', 'Enter a weight', '95'], ['Reps', 'Enter reps', '8']] as const) {
        const box = where.getByRole('textbox', { name });
        await box.click();
        await box.press('Backspace');
        await expect(box).toHaveValue('');
        await expect(where.getByRole('button', { name: ask })).toBeDisabled();
        await box.blur();
        await expect(box).toHaveValue('');
        await expect(where.getByRole('button', { name: ask })).toBeDisabled();
        await type(box, value);
        await expect(where.getByRole('button', { name: save })).toBeEnabled();
      }
    };
    await asks(page, 'Log set');
    // It is still asking after a reload.
    await reps.click();
    await reps.press('Backspace');
    await reps.blur();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Enter reps' })).toBeDisabled();
    expect(posts).toEqual([]);
    await type(reps, '8');
    expect(await logs(page)).toMatchObject({ weight: 95, reps: 8 });
    await dismissPrCelebration(page);

    const sheet = await openEdit(page);
    await asks(sheet, 'Save');
    expect(await corrects(page, sheet)).toMatchObject({ weight: 95, reps: 8 });
  });

  test('the bar in Customize, saved by Done straight from typing', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Barbell Bench Press');
    // Each different from the one before: closing with the same bar saves nothing. The last is
    // over the most a box takes: the line that says so must not move Done from under the tap.
    for (const text of ['62,5', '1,250', '0', '7x5', '10.129', '99999']) {
      await page.getByRole('button', { name: 'Customize this exercise' }).click();
      const bar = page.getByRole('textbox', { name: 'Your bar (lb)' });
      await bar.click();
      await bar.pressSequentially(text);
      const body = await sent(page, 'PUT', /\/plates$/, () => page.getByRole('button', { name: 'Done', exact: true }).click());
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.getByRole('button', { name: 'Customize this exercise' }).click();
      expect(body).toMatchObject({ barWeight: await shown(bar), barUnit: 'lb' });
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });

  test('added weight on a bodyweight move, where empty is none', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Pull-up');
    const added = await addedWeightField(page);
    for (const text of ['25', '2,5']) {
      await type(added, text);
      const screen = { weight: await shown(added), reps: await shown(page.getByRole('textbox', { name: 'Reps' })) };
      expect(await logs(page)).toMatchObject(screen);
      await dismissPrCelebration(page);
    }
    const sheet = await openEdit(page);
    const box = sheet.getByRole('textbox', { name: 'Added (lb)' });
    await box.click();
    await box.press('Backspace');
    await box.blur();
    await expect(box).toHaveValue('0');
    expect(await corrects(page, sheet)).toMatchObject({ weight: 0 });
    await expect(sheet).toBeHidden();
    await added.click();
    await added.press('Backspace');
    await added.blur();
    expect(await logs(page)).toMatchObject({ weight: 0 });
  });

  test('distance and time', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await pickExercise(page, 'Run');
    const distance = page.getByLabel(/^Distance \(/);
    const time = page.getByLabel('Time', { exact: true });
    for (const [text, long] of [['3.1', 27 * 60 + 5], ['2,25', 20 * 60 + 45], ['1.239', 600]] as const) {
      await type(distance, text);
      await setHoldSeconds(page, long);
      const screen = { distance: await shown(distance), durationSeconds: await seconds(time) };
      expect(screen.durationSeconds).toBe(long);
      expect(await logs(page)).toMatchObject(screen);
      await dismissPrCelebration(page);
    }
    const sheet = await openEdit(page);
    await type(sheet.getByLabel(/^Distance \(/), '4,5');
    await sheet.getByTitle('Increase Time').click();
    const screen = {
      distance: await shown(sheet.getByLabel(/^Distance \(/)),
      durationSeconds: await seconds(sheet.getByLabel('Time', { exact: true })),
    };
    expect(screen.distance).toBe(4.5);
    expect(await corrects(page, sheet)).toMatchObject(screen);
  });

  test('targets and time in the routine builder, and the timed review', async ({ page, request }) => {
    const email = await registerHousehold(page, request, 'Casey');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill('Zorp Boxes');
    await addExercisesToRoutine(page, ['Push-up', 'Barbell Bench Press']);
    await builder.getByRole('switch', { name: 'Timed' }).check();
    await builder.getByRole('button', { name: /^Details: Barbell Bench Press/ }).click();
    const details = page.getByRole('dialog', { name: 'Barbell Bench Press' });
    await details.getByRole('button', { name: /^Add your targets/ }).click();
    const target = { weight: details.getByLabel(/^Target weight/), reps: details.getByLabel(/^Target reps/) };
    await type(target.weight, '72,5');
    await type(target.reps, '9.5');
    const aimed = { weight: await shown(target.weight), reps: await shown(target.reps) };
    expect(aimed).toEqual({ weight: 72.5, reps: 95 });
    await details.getByRole('button', { name: 'Done', exact: true }).click();
    const routine = await sent(page, 'POST', /\/routines$/, () => builder.getByRole('button', { name: 'Save routine' }).click());
    expect(JSON.stringify(routine)).toMatch(/"targetWeight":72\.5\b/);
    expect(JSON.stringify(routine)).toMatch(/"targetReps":95\b/);

    await page.getByRole('button', { name: /^Start / }).click();
    // One thing done, so ending it has something to review (a run with nothing in it shows none).
    const player = page.getByRole('region', { name: 'Routine player' });
    await player.getByRole('button', { name: 'Done, continue to Barbell Bench Press' }).click();
    await player.getByRole('button', { name: 'End', exact: true }).click();
    await page.getByRole('dialog', { name: 'End Zorp Boxes?' }).getByRole('button', { name: 'End' }).click();
    await openNumbers(page);
    const review = numbersPage(page);
    await review.getByRole('button', { name: /^Barbell Bench Press, Skipped/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Barbell Bench Press' });
    await sheet.getByRole('button', { name: 'Save this after all' }).click();
    const boxes = { weight: sheet.getByRole('textbox', { name: /^Weight/ }), reps: sheet.getByRole('textbox', { name: /^Reps/ }) };
    await type(boxes.weight, '1,250');
    await type(boxes.reps, '6');
    const screen = { weight: await shown(boxes.weight), reps: await shown(boxes.reps) };
    await sheet.getByRole('button', { name: 'Done', exact: true }).click();
    await closeNumbers(page);
    // The push-ups are saved too: the request that counts is the bench's.
    const saved = page.waitForRequest((r) => /\/live-sets$/.test(r.url()) && r.postDataJSON()?.weight === screen.weight);
    await finishRoutine(page);
    expect((await saved).postDataJSON()).toMatchObject(screen);
  });

  test('a range of reps, in a routine and in one week of a program', async ({ page, request }) => {
    await householdWithProgram(page, request, 'Casey', {
      name: 'Zorp Weeks', routines: { 'Zorp Push': ['Barbell Bench Press'] }, weeks: [['Zorp Push'], ['Zorp Push']], started: false,
    });
    const fill = async (sheet: Locator, weight: string, reps: string, most: string) => {
      await sheet.getByRole('switch', { name: 'Rep range' }).check();
      await type(sheet.getByLabel(/^Target weight/), weight);
      await type(sheet.getByLabel(/^Target reps from/), reps);
      await type(sheet.getByLabel(/^Target reps up to/), most);
      const numbers = {
        targetWeight: await shown(sheet.getByLabel(/^Target weight/)),
        targetReps: await shown(sheet.getByLabel(/^Target reps from/)),
        targetRepsMax: await shown(sheet.getByLabel(/^Target reps up to/)),
      };
      await sheet.getByRole('button', { name: 'Done', exact: true }).click();
      return numbers;
    };
    // The program's own Zorp Push, which every week does.
    await page.getByRole('link', { name: 'Routines' }).click();
    await showMyPrograms(page);
    await page.getByRole('button', { name: 'Zorp Weeks', exact: true }).click();
    await page.getByRole('button', { name: 'Zorp Push', exact: true }).first().click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await routineBuilder(page).getByRole('button', { name: /^Details: Barbell Bench Press/ }).click();
    const step = page.getByRole('dialog', { name: 'Barbell Bench Press' });
    await step.getByRole('button', { name: /^Add your targets/ }).click();
    const usual = await fill(step, '95', '10', '12');
    expect(usual).toEqual({ targetWeight: 95, targetReps: 10, targetRepsMax: 12 });
    const routine = await sent(page, 'PUT', /\/routines\/\d+$/, () => routineBuilder(page).getByRole('button', { name: 'Save', exact: true }).click());
    expect(routine.exercises[0]).toMatchObject({ ...usual, targetSetCount: 3 });

    await page.getByRole('button', { name: '← Program' }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('button', { name: 'Open week 2' }).click();
    await page.getByRole('button', { name: /^Details: Zorp Push \(week 2/ }).click();
    await page.getByRole('button', { name: /^Targets for week 2/ }).click();
    await page.getByRole('button', { name: /^Barbell Bench Press.*95 lb × 10–12/ }).click();
    const week = await fill(page.getByRole('dialog', { name: 'Barbell Bench Press' }), '62,5', '6', '8');
    expect(week).toEqual({ targetWeight: 62.5, targetReps: 6, targetRepsMax: 8 });
    await page.getByRole('dialog', { name: 'Zorp Push' }).getByRole('button', { name: 'Done' }).click();
    const program = await sent(page, 'PUT', /\/programs\/\d+$/, () => page.getByRole('button', { name: 'Save', exact: true }).click());
    expect(program.workouts[0]).not.toHaveProperty('targets');
    expect(program.workouts[1].targets).toEqual([expect.objectContaining({ ...week, targetSetCount: 3 })]);
  });

  test('body weight, on its own page', async ({ page, request }) => {
    await registerHousehold(page, request, 'Casey');
    await turnOnBodyWeight(page, 'Casey');
    await openBodyWeight(page);
    for (const text of ['181.5', '62,5', '10.129']) {
      await page.getByRole('button', { name: 'Add weight' }).click();
      const sheet = page.getByRole('dialog');
      const box = sheet.getByRole('textbox', { name: /^Body weight/ });
      await type(box, text);
      const weight = await shown(box);
      const save = () => sheet.getByRole('button', { name: 'Save' }).click();
      expect(await sent(page, 'PUT', /\/body-weights\//, save)).toMatchObject({ weight });
      await expect(sheet).toHaveCount(0);
    }
  });

  test('body weight on a check-in', async ({ page, request }) => {
    const email = await registerHousehold(page, request, 'Casey');
    await setBillingPlan(request, email, 'PRO');
    await page.reload();
    await page.locator('.account-menu').getByRole('button').click();
    await page.getByRole('menuitem', { name: 'Check-ins' }).click();
    const box = page.getByLabel(/^Body weight/);
    for (const text of ['181.5', '62,5', '1e2']) {
      await type(box, text);
      const bodyWeight = await shown(box);
      expect(await sent(page, 'POST', /\/check-ins$/, () => page.getByRole('button', { name: 'Save check-in' }).click())).toMatchObject({ bodyWeight });
      await expect(box).toHaveValue('');
    }
  });
});
