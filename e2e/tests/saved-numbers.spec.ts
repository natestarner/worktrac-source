import { test, expect, type Locator, type Page } from '@playwright/test';
import { closeNumbers, finishRoutine, numbersPage, openNumbers } from './support/timed';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { openBodyWeight, turnOnBodyWeight } from './support/bodyWeight';
import {
  addedWeightField,
  addEmptyCircuit,
  addExercisesToRoutine,
  backToPicker,
  dismissPrCelebration,
  dragIntoCircuit,
  logSetButton,
  pickExercise,
  routineBuilder,
  setHoldSeconds,
  startNewRoutine,
} from './support/exercises';
import { waitForOutboxDrain } from './support/offline';

// What was keyed is what the server holds (Nate, 2026-12-27). number-boxes.spec.ts compares each box with the
// request it sends; this reads the numbers back from the server once everything has synced, in kilos and
// in small steps, where a rounding or a unit mix-up would show. In both units where the numbers differ.

const BENCH = 'Barbell Bench Press';
const DUMBBELL = 'Dumbbell Bench Press';
const SQUAT = 'Barbell Back Squat';

async function type(box: Locator, text: string) {
  await box.click();
  await box.press('ControlOrMeta+a');
  await box.pressSequentially(text);
  await box.blur();
}

// Puts the household in this unit, and answers a reader of what the server holds.
async function household(page: Page, unit: 'lb' | 'kg') {
  const { apiUrl } = await (await page.request.get('/config.json')).json();
  const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
  const headers = { Authorization: `Bearer ${token}` };
  const get = async (path: string) => {
    const response = await page.request.get(`${apiUrl}/api${path}`, { headers });
    expect(response.ok(), path).toBe(true);
    return response.json();
  };
  if (unit === 'kg') {
    expect((await page.request.put(`${apiUrl}/api/account/default-unit`, { headers, data: { defaultUnit: unit } })).ok()).toBe(true);
    await page.reload();
  }
  const [{ id }] = await get('/people');
  return {
    account: async () => (await get('/auth/me')).account,
    exercise: async (name: string) => (await get(`/people/${id}/exercises`)).find((e: { name: string }) => e.name === name),
    routine: async () => (await get(`/people/${id}/routines`))[0],
    bodyWeights: () => get(`/people/${id}/body-weights`),
    // The sets of the workout under way or just ended, an exercise at a time.
    sets: async () => {
      await waitForOutboxDrain(page);
      const [workout] = await get(`/people/${id}/history`);
      return workout.entries.flatMap((entry: { sets: unknown[] }) => entry.sets);
    },
  };
}

const numbers = (sets: Array<Record<string, unknown>>) => sets.map(({ weight, reps, unit }) => [weight, reps, unit]);

async function newRoutine(page: Page, name: string, exercises: string[], { timed = false } = {}) {
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  const builder = routineBuilder(page);
  await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(name);
  await addExercisesToRoutine(page, exercises);
  if (timed) await builder.getByRole('switch', { name: 'Timed' }).check();
  return builder;
}

async function openStep(page: Page, name: string) {
  await routineBuilder(page).getByRole('button', { name: new RegExp(`^Details: ${name}`) }).click();
  return page.getByRole('dialog', { name, exact: true });
}

const done = (sheet: Locator) => sheet.getByRole('button', { name: 'Done', exact: true }).click();

async function saveRoutine(page: Page) {
  await routineBuilder(page).getByRole('button', { name: /^Save/ }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);
}

const target = (weight: number | null, reps: number | null, unit: string) => ({ targetWeight: weight, targetReps: reps, targetUnit: weight == null ? null : unit });

for (const unit of ['lb', 'kg'] as const) {
  test.describe(`What was keyed is what the server holds, in ${unit}`, () => {
    test('sets, a corrected set, and warm-ups marked and unmarked', async ({ page, request }) => {
      await registerHousehold(page, request, 'Casey');
      const server = await household(page, unit);
      await pickExercise(page, BENCH);
      const weight = page.getByRole('textbox', { name: `Weight (${unit})` });
      const reps = page.getByRole('textbox', { name: 'Reps' });
      await expect(reps).toHaveValue('8');
      const keyed: Array<[string, number, string]> = [
        ['0.25', 0.25, '20'], ['22,25', 22.25, '12'], ['61.25', 61.25, '7'], ['102.13', 102.13, '5'], ['1,250', 1250, '1'],
      ];
      for (const [text, , times] of keyed) {
        await type(weight, text);
        await type(reps, times);
        await logSetButton(page).click();
        await dismissPrCelebration(page);
      }
      // One more from − and +, off a number with decimals.
      await type(weight, '62.35');
      await page.getByTitle(/^Increase Weight/).click();
      const stepped = Number(await weight.inputValue());
      expect(stepped).toBeGreaterThan(62.35);
      await type(reps, '9');
      await logSetButton(page).click();
      const all = [...keyed.map(([, value, times]) => [value, Number(times), unit]), [stepped, 9, unit]];
      expect(numbers(await server.sets())).toEqual(all);

      const row = (text: string) => page.locator('.log-sets-list > div').filter({ has: page.getByText(text, { exact: true }) });
      const mark = (text: string) => row(text).getByRole('button', { name: 'Warm-up' }).click();
      await mark(`0.25 ${unit} × 20`);
      await mark(`22.25 ${unit} × 12`);
      await expect(row(`22.25 ${unit} × 12`)).toContainText('Warm-up set');
      await mark(`22.25 ${unit} × 12`);
      await expect(row(`22.25 ${unit} × 12`)).not.toContainText('Warm-up set');
      await row(`61.25 ${unit} × 7`).getByRole('button', { name: 'Edit', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'Edit set' });
      await type(sheet.getByRole('textbox', { name: `Weight (${unit})` }), '40,75');
      await sheet.getByRole('button', { name: 'Save' }).click();
      await expect(sheet).toBeHidden();
      all[2] = [40.75, 7, unit];
      const sets = await server.sets();
      expect(numbers(sets)).toEqual(all);
      expect(sets.map((s: { warmup?: boolean }) => s.warmup === true)).toEqual([true, false, false, false, false, false]);
    });

    test('added weight, distance and time', async ({ page, request }) => {
      await registerHousehold(page, request, 'Casey');
      const server = await household(page, unit);
      await pickExercise(page, 'Pull-up');
      const added = await addedWeightField(page, unit);
      await type(added, '7,25');
      await type(page.getByRole('textbox', { name: 'Reps' }), '6');
      await logSetButton(page).click();
      await dismissPrCelebration(page);

      await backToPicker(page);
      await pickExercise(page, 'Run');
      const distance = page.getByLabel(/^Distance \(/);
      const distanceUnit = (await distance.getAttribute('aria-label'))?.match(/\((.+)\)/)?.[1];
      await type(distance, '5,05');
      await setHoldSeconds(page, 27 * 60 + 5);
      await logSetButton(page).click();
      const [pullUp, run] = await server.sets();
      expect(pullUp).toMatchObject({ weight: 7.25, reps: 6, unit });
      expect(run).toMatchObject({ distance: 5.05, distanceUnit, durationSeconds: 27 * 60 + 5 });
    });

    test('targets for every set, for each set, and for an alternative', async ({ page, request }) => {
      await registerHousehold(page, request, 'Casey');
      const server = await household(page, unit);
      await newRoutine(page, 'Zorp Targets', [BENCH, SQUAT]);

      const bench = await openStep(page, BENCH);
      await bench.getByRole('button', { name: /^Add your targets/ }).click();
      await bench.getByRole('switch', { name: 'Different weight and reps each set' }).check();
      const each = [['42.25', '12'], ['45,75', '10'], ['47.5', '8']];
      for (const [i, [weight, reps]] of each.entries()) {
        await type(bench.getByLabel(new RegExp(`^Target weight, set ${i + 1}:`)), weight);
        await type(bench.getByLabel(new RegExp(`^Target reps, set ${i + 1}:`)), reps);
      }
      await bench.getByRole('button', { name: /^Add an alternative/ }).click();
      const add = page.getByRole('dialog', { name: 'Add an alternative' });
      await add.getByRole('textbox', { name: 'Search all exercises' }).fill(DUMBBELL);
      await add.getByRole('button', { name: new RegExp(`^${DUMBBELL}`) }).first().click();
      await done(bench);

      const squat = await openStep(page, SQUAT);
      await squat.getByRole('button', { name: /^Add your targets/ }).click();
      await squat.getByRole('button', { name: 'More sets' }).click();
      await type(squat.getByLabel(/^Target weight:/), '102,25');
      await type(squat.getByLabel(/^Target reps:/), '5');
      await done(squat);
      await saveRoutine(page);

      const benchSets = [target(42.25, 12, unit), target(45.75, 10, unit), target(47.5, 8, unit)];
      const saved = await server.routine();
      expect(saved.exercises[0]).toMatchObject({ ...benchSets[0], targetSetCount: 3, targetSets: benchSets });
      expect(saved.exercises[1]).toMatchObject({ ...target(102.25, 5, unit), targetSetCount: 4, targetSets: null });

      // Changing one number in the saved routine leaves every other as it was.
      await page.reload();
      await page.getByText('Zorp Targets', { exact: true }).click();
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      const again = await openStep(page, BENCH);
      await type(again.getByLabel(/^Target weight, set 2:/), '46.13');
      await done(again);
      await saveRoutine(page);
      benchSets[1] = target(46.13, 10, unit);
      const changed = await server.routine();
      expect(changed.exercises[0]).toMatchObject({ ...benchSets[0], targetSetCount: 3, targetSets: benchSets });
      expect(changed.exercises[1]).toMatchObject({ ...target(102.25, 5, unit), targetSetCount: 4, targetSets: null });
    });

    test('a target for each round of a timed routine, its times, and the numbers in its review', async ({ page, request }) => {
      const email = await registerHousehold(page, request, 'Casey');
      await setEarlyAccess(request, email, 'timed_routines');
      const server = await household(page, unit);
      await page.reload();
      const builder = await newRoutine(page, 'Zorp Rounds', [BENCH, 'Plank'], { timed: true });
      await addEmptyCircuit(page);
      await dragIntoCircuit(page, BENCH, 'Plank');
      await builder.getByRole('button', { name: 'Fewer rounds' }).click();
      const bench = await openStep(page, BENCH);
      await bench.getByRole('button', { name: /^Add your targets/ }).click();
      await bench.getByRole('switch', { name: 'Different weight and reps each round' }).check();
      for (const [i, [weight, reps]] of [['42.25', '12'], ['47,75', '10']].entries()) {
        await type(bench.getByLabel(new RegExp(`^Target weight, round ${i + 1}:`)), weight);
        await type(bench.getByLabel(new RegExp(`^Target reps, round ${i + 1}:`)), reps);
      }
      await done(bench);
      const plank = await openStep(page, 'Plank');
      await plank.getByRole('button', { name: /^Custom time/ }).click();
      const time = page.getByRole('dialog', { name: 'Time' });
      for (const [column, digits] of [['Minutes', '1'], ['Seconds', '35']]) {
        await time.getByRole('listbox', { name: column }).focus();
        for (const digit of digits) await page.keyboard.press(digit);
      }
      await done(time);
      await done(plank);
      await saveRoutine(page);

      const rounds = [target(42.25, 12, unit), target(47.75, 10, unit)];
      const [first, second] = (await server.routine()).exercises;
      expect(first).toMatchObject({ ...rounds[0], targetSets: rounds });
      expect(second.durationSeconds).toBe(95);

      // Round 1 as planned; round 2 corrected in the review.
      await page.reload();
      await page.getByRole('button', { name: /^Start / }).click();
      const player = page.getByRole('region', { name: 'Routine player' });
      await player.getByRole('button', { name: /^Start now/ }).click();
      await player.getByRole('button', { name: /^Done/ }).click();
      await player.getByRole('button', { name: /Skip/ }).first().click();
      await player.getByRole('button', { name: /^Done/ }).click();
      await player.getByRole('button', { name: 'End', exact: true }).click();
      await page.getByRole('dialog', { name: 'End Zorp Rounds?' }).getByRole('button', { name: 'End' }).click();
      await openNumbers(page);
      const review = numbersPage(page);
      await review.getByRole('button', { name: new RegExp(`^${BENCH}`) }).click();
      const sheet = page.getByRole('dialog', { name: BENCH });
      await type(sheet.getByLabel(`Weight (${unit}), Round 2`), '48.13');
      await type(sheet.getByLabel('Reps, Round 2'), '9');
      await done(sheet);
      await closeNumbers(page);
      await finishRoutine(page);
      await expect(page).toHaveURL(/\/app\/log$/);
      const sets = (await server.sets()).filter((s: { reps: number }) => s.reps > 0);
      expect(numbers(sets)).toEqual([[42.25, 12, unit], [48.13, 9, unit]]);
    });

    test('a suggested weight, and its Undo', async ({ page, request }) => {
      await registerHousehold(page, request, 'Casey');
      const server = await household(page, unit);
      await newRoutine(page, 'Zorp Suggest', [BENCH]);
      const bench = await openStep(page, BENCH);
      await bench.getByRole('button', { name: /^Add your targets/ }).click();
      await type(bench.getByLabel(/^Target weight:/), '61.25');
      await type(bench.getByLabel(/^Target reps:/), '8');
      await bench.getByRole('button', { name: 'Fewer sets' }).click();
      await bench.getByRole('button', { name: 'Fewer sets' }).click();
      await done(bench);
      await saveRoutine(page);

      const start = async () => {
        await page.getByRole('link', { name: 'Routines' }).click();
        await page.getByRole('button', { name: /^Start / }).click();
      };
      const weight = page.getByRole('textbox', { name: `Weight (${unit})` });
      await start();
      await expect(weight).toHaveValue('61.25');
      await logSetButton(page).click();
      await dismissPrCelebration(page);
      await waitForOutboxDrain(page);
      await page.getByRole('region', { name: /^Routine: / }).getByRole('button', { name: 'Finish routine' }).click();
      await page.getByRole('dialog', { name: 'End this workout?' }).getByRole('button', { name: 'End workout' }).click();
      await page.getByRole('dialog', { name: 'Workout done' }).getByRole('button', { name: 'Close' }).click();
      await waitForOutboxDrain(page);

      await start();
      const offer = page.getByRole('button', { name: new RegExp(`^Try [\\d.]+ ${unit}$`) });
      const offered = Number((await offer.textContent())?.match(/[\d.]+/)?.[0]);
      expect(offered).toBeGreaterThan(61.25);
      const held = async () => {
        await waitForOutboxDrain(page);
        const [step] = (await server.routine()).exercises;
        return { weight: step.targetWeight, reps: step.targetReps, unit: step.targetUnit, sets: step.targetSetCount };
      };
      await offer.click();
      await expect(weight).toHaveValue(String(offered));
      expect(await held()).toEqual({ weight: offered, reps: 8, unit, sets: 1 });
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(weight).toHaveValue('61.25');
      expect(await held()).toEqual({ weight: 61.25, reps: 8, unit, sets: 1 });
      await offer.click();
      await logSetButton(page).click();
      await dismissPrCelebration(page);
      expect(await held()).toEqual({ weight: offered, reps: 8, unit, sets: 1 });
      expect(numbers(await server.sets())).toEqual([[offered, 8, unit]]);
    });

    test('a bar of any weight, and every size of plate', async ({ page, request }) => {
      await registerHousehold(page, request, 'Casey');
      const server = await household(page, unit);
      await pickExercise(page, BENCH);
      await page.getByRole('button', { name: 'Customize this exercise' }).click();
      const bar = page.getByRole('textbox', { name: `Your bar (${unit})` });
      await type(bar, '17,25');
      await page.getByTitle(/^Increase Your bar/).click();
      const shown = Number(await bar.inputValue());
      expect(shown).toBeGreaterThan(17.25);
      await page.getByRole('button', { name: /Household.s plates/ }).click();
      await page.getByRole('button', { name: 'What we own' }).click();
      await page.getByRole('button', { name: /^Small plates/ }).click();
      // A different number of each, so a size saved as another would show.
      const rows = page.locator('.plate-row');
      const sizes = (await page.locator('.plate-row-size').allTextContents()).map((text) => text.replace(` ${unit}`, '').trim());
      expect(sizes.length).toBeGreaterThan(8);
      const owned: Record<string, number> = {};
      for (const [i, size] of sizes.entries()) {
        const count = rows.nth(i).locator('.plate-row-count');
        const read = async () => Number((await count.textContent())?.match(/\d+/)?.[0] ?? 0);
        for (let had = await read(); had !== i % 4; had = await read()) {
          await rows.nth(i).getByRole('button', { name: had > i % 4 ? /^One pair fewer/ : /^One pair more/ }).click();
        }
        owned[size] = i % 4;
      }
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(page.getByRole('button', { name: /Household.s plates/ })).toContainText('What we own');
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);

      expect(await server.exercise(BENCH)).toMatchObject({ barWeight: shown, barUnit: unit });
      const { plates } = await server.account();
      expect(Object.fromEntries(sizes.map((size) => [size, plates[unit][size] ?? 0]))).toEqual(owned);
    });

    test('body weight, and it stays as keyed when the household changes units', async ({ page, request }) => {
      await registerHousehold(page, request, 'Casey');
      const server = await household(page, unit);
      await turnOnBodyWeight(page, 'Casey');
      await openBodyWeight(page);
      const keyed = [];
      for (const [text, value] of [['72.35', 72.35], ['72,4', 72.4]] as const) {
        await page.getByRole('button', { name: 'Add weight' }).click();
        const sheet = page.getByRole('dialog');
        await type(sheet.getByRole('textbox', { name: /^Body weight/ }), text);
        await sheet.getByRole('button', { name: 'Save' }).click();
        await expect(sheet).toHaveCount(0);
        await waitForOutboxDrain(page);
        keyed.push(value);
        const [today] = await server.bodyWeights();
        expect(today).toMatchObject({ weight: value, unit });
      }
      await household(page, unit === 'lb' ? 'kg' : 'lb');
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Body weight', exact: true })).toBeVisible();
      expect(await server.bodyWeights()).toMatchObject([{ weight: 72.4, unit }]);
    });
  });
}

test('numbers saved in pounds stay in pounds when the household moves to kilos and corrects something else', async ({ page, request }) => {
  await registerHousehold(page, request, 'Casey');
  let server = await household(page, 'lb');
  await newRoutine(page, 'Zorp Units', [BENCH]);
  const bench = await openStep(page, BENCH);
  await bench.getByRole('button', { name: /^Add your targets/ }).click();
  await type(bench.getByLabel(/^Target weight:/), '102.5');
  await type(bench.getByLabel(/^Target reps:/), '8');
  await done(bench);
  await saveRoutine(page);
  await page.getByRole('link', { name: 'Log', exact: true }).click();
  await pickExercise(page, BENCH);
  await type(page.getByRole('textbox', { name: 'Weight (lb)' }), '137.5');
  await type(page.getByRole('textbox', { name: 'Reps' }), '5');
  await logSetButton(page).click();
  await dismissPrCelebration(page);
  expect(numbers(await server.sets())).toEqual([[137.5, 5, 'lb']]);

  server = await household(page, 'kg');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit set' });
  await type(sheet.getByRole('textbox', { name: 'Reps' }), '6');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  expect(numbers(await server.sets())).toEqual([[137.5, 6, 'lb']]);

  await page.getByRole('link', { name: 'Routines' }).click();
  await page.getByText('Zorp Units', { exact: true }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const again = await openStep(page, BENCH);
  await type(again.getByLabel(/^Target reps:/), '9');
  await done(again);
  await saveRoutine(page);
  expect((await server.routine()).exercises[0]).toMatchObject(target(102.5, 9, 'lb'));
});

// The wheel by hand, not by keys as everywhere else. After a tap on the row already in the middle it
// ignored the next flick: it showed the new time and saved the old one (2026-12-27).
test('the time showing on the wheel is the time saved', async ({ page, request }) => {
  await registerHousehold(page, request, 'Casey');
  const server = await household(page, 'lb');
  await pickExercise(page, 'Plank');
  await page.locator('.stepper-row:has(input[aria-label="Time"])').locator('.stepper-value').click();
  const sheet = page.getByRole('dialog');
  const flick = (column: 'Minutes' | 'Seconds', to: number) =>
    sheet.getByRole('listbox', { name: column }).evaluate((el, row) => {
      el.dispatchEvent(new Event('touchstart', { bubbles: true })); // a finger, so not the sheet still opening
      el.scrollTo({ top: row * (el.querySelector('[data-wheel-option]') as HTMLElement).offsetHeight });
    }, to);
  await sheet.getByRole('listbox', { name: 'Seconds' }).getByRole('option', { selected: true }).click();
  await flick('Minutes', 2);
  await flick('Seconds', 47);
  await expect(sheet.getByRole('status')).toHaveText('2:47');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await logSetButton(page).click();
  await dismissPrCelebration(page);
  expect((await server.sets())[0]).toMatchObject({ durationSeconds: 167 });
});
