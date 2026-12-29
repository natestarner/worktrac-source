import { expect, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// Starting a TIMED routine opens the player (phase 4; phase 3 opened today's routine flow with the
// step's time on the Target line). A step left as a Countdown with no time warns once first ("Start
// anyway"). The player gets ready for 10 seconds, then counts the first step down by the wall clock,
// with its note. Starting writes nothing to the server and the player touches no network, so the
// warning, the start and the clock are the same with no signal as online.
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
  // The button is in the step's sheet; the time sheet opens over it.
  await page.getByRole('button', { name: button }).click();
  const sheet = page.getByRole('dialog', { name: title });
  const seconds = sheet.getByRole('listbox', { name: 'Seconds' });
  await seconds.focus();
  for (const digit of digits) await seconds.press(digit);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden();
}

forEachConnectivityMode<void>('a timed routine opens the player and counts its first step, in every mode', {
  async setup(page, request) {
    // "Say the next exercise" is on, with the browser's voice replaced by a list of what it was given.
    await page.addInitScript(() => {
      localStorage.setItem('worktrac-say-next', '1');
      const said: string[] = [];
      Object.assign(window, { said });
      SpeechSynthesis.prototype.speak = (words) => void said.push(words.text.trim());
    });
    const email = await registerHousehold(page, request, 'Odile');
    await setEarlyAccess(request, email, 'timed_routines');
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    const builder = routineBuilder(page);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    await addExercisesToRoutine(page, ['Run', 'Barbell Bench Press']);
    await builder.getByRole('switch', { name: 'Timed' }).check();

    // Run: the cardio default (5:00), 30 seconds' rest after it, and a step note.
    await builder.getByRole('button', { name: 'Details: Run (1 of 2)' }).click();
    await pickTime(page, 'Rest after: Run (1 of 2) None', 'Rest after', '30');
    await page.getByRole('button', { name: 'Add a step note: Run (1 of 2)' }).click();
    await page.getByLabel('Step note: Run (1 of 2)', { exact: true }).fill('Easy pace');
    await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click();
    // The bench press as a Countdown with no time yet.
    await builder.getByRole('button', { name: 'Details: Barbell Bench Press (2 of 2)' }).click();
    const bench = page.getByRole('dialog');
    await bench.getByRole('group', { name: 'Step kind: Barbell Bench Press (2 of 2)' }).getByRole('button', { name: 'Countdown' }).click();
    await expect(bench.getByText('Pick a time for this countdown.', { exact: true })).toBeVisible();
    await bench.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await builder.getByRole('button', { name: 'Save routine' }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
    await expect(page.getByText('About 6 min · Timed', { exact: true })).toBeVisible();
  },

  async navigate(page) {
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(page.getByText(NAME, { exact: true })).toBeVisible();
  },

  async act(page) {
    await page.getByRole('button', { name: /^Start / }).click();
    const warning = page.getByRole('dialog', { name: '1 step has no time set' });
    await expect(warning.getByText('It will wait for you instead of counting down.', { exact: true })).toBeVisible();
    await warning.getByRole('button', { name: 'Start anyway' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    await expect(page).toHaveURL(/\/app\/play$/);
    const player = page.getByRole('region', { name: 'Routine player' });
    await expect(player.getByRole('heading', { name: 'Get ready' })).toBeVisible();
    await expect(player.getByText('Step 1 of 2', { exact: true })).toBeVisible();
    // The next step carries its note as typed (the player hand-off; Duet loop 5, P1), and the
    // get-ready shows its target lane.
    await expect(player.locator('.player-next-name')).toHaveText('Run · Easy pace');
    // Said aloud too, with no signal needed.
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { said: string[] }).said.filter(Boolean)))
      .toEqual(['Get ready. Next: Run, Easy pace']);
    // The get-ready runs out by itself (10 seconds) and the Run counts down from 5:00, with its note.
    await expect(player.getByRole('heading', { name: 'Run' })).toBeVisible({ timeout: 15_000 });
    await expect(player.getByText('of 5:00', { exact: true })).toBeVisible();
    await expect(player.getByText('Easy pace', { exact: true })).toBeVisible();
    await expect(player.getByRole('timer')).toHaveText(/^4:5\d$/);
    // The bench press, a Countdown with no time, comes next and will wait for Done.
    await expect(player.locator('.player-next-name')).toHaveText('Barbell Bench Press');
    // Minimized, the run keeps going in the bar (and the tab bar is back for the History check).
    await player.getByRole('button', { name: 'Minimize player' }).click();
    await expect(page.getByRole('region', { name: 'Routine playing' }).getByText('Run · Easy pace', { exact: true })).toBeVisible();
  },
});
