import { expect, test } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';

// The player after the app is reloaded or killed (phase 4, "When the run is interrupted"). The run
// is written to the device synchronously on every change and moved on by the wall clock, so a
// reload comes back where the clock says the run is -- not at the start of the step it was on --
// and a run waiting for its review is still waiting. Online only: `vite dev` has no service worker,
// so a reload with no connection cannot be driven here; the run itself touches no network, which
// the parity specs (parity-timed-start, parity-player-leave-reopen) show in every mode.

const NAME = 'Zorp Intervals';

test('a reload mid-run continues by the wall clock, and a run waiting for its review survives one', async ({ page, request }) => {
  const email = await registerHousehold(page, request, 'Quill');
  await setEarlyAccess(request, email, 'timed_routines');
  await page.reload();
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  const builder = routineBuilder(page);
  await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExercisesToRoutine(page, ['Run', 'Plank']);
  await builder.getByRole('switch', { name: 'Timed' }).check();
  await builder.getByRole('button', { name: 'Save routine' }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);

  await page.getByRole('button', { name: /^Start / }).click();
  const player = page.getByRole('region', { name: 'Routine player' });
  await expect(player.getByRole('heading', { name: 'Get ready' })).toBeVisible();

  // Six seconds into the ten-second get-ready, the app goes away and comes back. Restarted, it would
  // count a fresh ten seconds; resumed, the Run starts about four seconds after the reload.
  await page.waitForTimeout(6_000);
  await page.reload();
  await expect(page).toHaveURL(/\/app\/play$/);
  await expect(player.getByText('Step 1 of 2', { exact: true })).toBeVisible();
  await expect(player.getByRole('heading', { name: 'Run' })).toBeVisible({ timeout: 7_000 });
  await expect(player.getByRole('timer')).toHaveText(/^4:5\d$/);

  // Past the first five seconds (a step left sooner counts as skipped), the run is ended: it waits
  // for its review, and a reload keeps it waiting.
  await expect(player.getByRole('timer')).toHaveText(/^4:5[0-4]$/, { timeout: 10_000 });
  await player.getByRole('button', { name: 'End', exact: true }).click();
  await page.getByRole('dialog', { name: `End ${NAME}?` }).getByRole('button', { name: 'End' }).click();
  const reviewed = page.getByRole('region', { name: 'Routine review' });
  await expect(reviewed.getByText('Review and save', { exact: true })).toBeVisible();
  await page.reload();
  await expect(reviewed.getByText('Review and save', { exact: true })).toBeVisible();
  // The Run keeps the time it ran; the Plank was never reached.
  await expect(reviewed.getByRole('button', { name: /^Run, 0:(0[5-9]|1\d)\. Edit$/ })).toBeVisible();
  await expect(reviewed.getByRole('button', { name: 'Plank, Skipped. Edit' })).toBeVisible();
});

// Nate, 2026-12-26: "Get ready" had only a line of text, so what to set up for couldn't be seen from across the room.
test('Get ready shows the first exercise large', async ({ page, request }) => {
  const email = await registerHousehold(page, request, 'Quill');
  await setEarlyAccess(request, email, 'timed_routines');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  const builder = routineBuilder(page);
  await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExercisesToRoutine(page, ['Plank']);
  await builder.getByRole('switch', { name: 'Timed' }).check();
  await builder.getByRole('button', { name: 'Save routine' }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);

  await page.getByRole('button', { name: /^Start / }).click();
  const player = page.getByRole('region', { name: 'Routine player' });
  await expect(player.getByRole('heading', { name: 'Get ready' })).toBeVisible();
  const picture = player.locator('.player-hero-thumb .exercise-thumb');
  await expect.poll(async () => (await picture.boundingBox())?.width ?? 0).toBeGreaterThan(150);
  await expect(player.getByRole('heading', { name: 'Plank' })).toBeVisible({ timeout: 15_000 });
  await expect(picture).toBeVisible();
});
