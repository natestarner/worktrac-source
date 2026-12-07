import { expect, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// Starting a TIMED routine (phase 3, the stepping stone before the player): it opens in today's
// routine flow, and the Log screen's Target line carries the step's time, the rest after it and its
// step note. A step left as a Countdown with no time warns once first ("Start anyway"). Starting
// writes nothing to the server, so the warning, the start and the Target line are the same with no
// signal as online.
//
// The routine is built online in setup: saving a routine is gated.

const NAME = 'Zorp Sprints';

// A tab tap straight after reconnecting, retried until the screen changes (the reason is in
// parity-routine-start.spec.ts's copy of this).
async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

async function pickTime(page: Page, button: string, title: string, digits: string) {
  await routineBuilder(page).getByRole('button', { name: button }).click();
  const sheet = page.getByRole('dialog', { name: title });
  const seconds = sheet.getByRole('listbox', { name: 'Seconds' });
  await seconds.focus();
  for (const digit of digits) await seconds.press(digit);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden();
}

forEachConnectivityMode<void>('a timed routine starts with its time on the Target line, in every mode', {
  async setup(page, request) {
    const email = await registerHousehold(page, request, 'Odile');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await page.getByRole('button', { name: 'New routine' }).click();
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExercisesToRoutine(page, ['Run', 'Barbell Bench Press']);
    await builder.getByRole('checkbox', { name: 'Timed' }).check();

    // Run: the cardio default (5:00), 30 seconds' rest after it, and a step note.
    await builder.getByRole('button', { name: 'Details: Run (1 of 2)' }).click();
    await pickTime(page, 'Rest after: Run (1 of 2) None', 'Rest after', '30');
    await builder.getByLabel('Step note: Run (1 of 2)').fill('Easy pace');
    // The bench press as a Countdown with no time yet: the amber "Set time".
    await builder.getByRole('button', { name: 'Details: Barbell Bench Press (2 of 2)' }).click();
    await builder.getByRole('group', { name: 'Step kind: Barbell Bench Press (2 of 2)' }).getByRole('button', { name: 'Countdown' }).click();
    await expect(builder.getByRole('button', { name: 'Step time: Barbell Bench Press (2 of 2) Set time' })).toBeVisible();

    await builder.getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
    await expect(page.getByText('About 6 min · Run, Barbell Bench Press', { exact: true })).toBeVisible();
  },

  async navigate(page) {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(page.getByText(NAME, { exact: true })).toBeVisible();
  },

  async act(page) {
    await page.getByRole('button', { name: 'Start routine' }).click();
    const warning = page.getByRole('dialog', { name: '1 step has no time set' });
    await expect(warning.getByText('It will wait for you instead of counting down.', { exact: true })).toBeVisible();
    await warning.getByRole('button', { name: 'Start anyway' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    await expect(page.getByText('1 of 2')).toBeVisible();
    await expect(page.getByText('5:00 · rest 0:30 · Easy pace', { exact: true })).toBeVisible();
    // Shown, never prefilled (docs/incidents/2026-08-12): the Time field is not the step's 5:00.
    const time = page.locator('.stepper-row').filter({ hasText: 'Time' }).locator('.stepper-value');
    await expect(time).toBeVisible();
    await expect(time).not.toHaveValue('5:00');
  },
});
