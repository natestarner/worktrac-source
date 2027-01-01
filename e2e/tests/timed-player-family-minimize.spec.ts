import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { addPerson } from './support/people';

// A family timed routine on one device (Nate, Dec 7): the player is the DEVICE's, so minimizing it
// minimizes it for everyone in the run, and opening it opens it for them all. Switching to someone
// else doing the routine used to reopen the player from their own last tab. Nothing here touches the
// network (the minimized state lives on the run, on the device), so it is the same in every mode;
// parity-player-leave-reopen.spec.ts runs the bar and the reopen across modes.

const NAME = 'Zorp Family Circuit';

function personPill(page: Page, name: string) {
  return page.locator('.person-pill-scroll').getByRole('button', { name: new RegExp(`\\b${name}\\b`) });
}

function playingBar(page: Page) {
  return page.getByRole('region', { name: 'Routine playing' });
}

async function familyRoutine(page: Page, request: APIRequestContext) {
  const email = await registerHousehold(page, request, 'Nate');
  await addPerson(page, 'Sam');
  await setEarlyAccess(request, email, 'family_routines');
  await setEarlyAccess(request, email, 'timed_routines');
  await page.reload();
  await personPill(page, 'Nate').click();

  await page.getByLabel('Sections').getByRole('link', { name: 'Routines' }).click();
  await startNewRoutine(page);
  const builder = routineBuilder(page);
  await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
  await addExercisesToRoutine(page, ['Run', 'Plank']);
  await builder.getByRole('switch', { name: 'Timed' }).check();
  await builder.getByRole('switch', { name: 'Family' }).check();
  await builder.getByRole('button', { name: 'Save routine' }).click();
  await expect(page).toHaveURL(/\/app\/routines$/);
}

test('minimizing the player minimizes it for everyone doing the routine on this device', async ({ page, request }) => {
  await familyRoutine(page, request);

  await page.getByRole('button', { name: /^Start / }).click();
  const ask = page.getByRole('dialog', { name: "Who's doing this?" });
  await ask.getByRole('checkbox', { name: 'Sam' }).check();
  await ask.getByRole('button', { name: 'Start for 2' }).click();
  const player = page.getByRole('region', { name: 'Routine player' });
  await expect(player.getByRole('heading', { name: 'Get ready' })).toBeVisible();

  // Minimized on Nate, it stays minimized on Sam: the playing bar, not the player. Sam's own last
  // tab is the player (everyone not holding the device was sent there at the start).
  await player.getByRole('button', { name: 'Minimize player' }).click();
  await expect(playingBar(page)).toBeVisible();
  await personPill(page, 'Sam').click();
  await expect(page).toHaveURL(/\/app\/log/);
  await expect(playingBar(page)).toBeVisible();
  await expect(player).toHaveCount(0);

  // And back to Nate: where he minimized it from, still minimized.
  await personPill(page, 'Nate').click();
  await expect(page).toHaveURL(/\/app\/routines$/);
  await expect(player).toHaveCount(0);

  // Opening it from the bar opens it, wherever it is opened from.
  await playingBar(page).getByRole('button', { name: /Open player$/ }).click();
  await expect(page).toHaveURL(/\/app\/play$/);
});

// Nate, 2027-01-01: "me too", with the routine already going.
test('somebody can join a family routine that was started alone, and the clock keeps running', async ({ page, request }) => {
  await familyRoutine(page, request);
  await page.getByRole('button', { name: /^Start / }).click();
  await page.getByRole('dialog', { name: "Who's doing this?" }).getByRole('button', { name: 'Start', exact: true }).click();
  const player = page.getByRole('region', { name: 'Routine player' });
  await expect(player.getByRole('heading', { name: 'Get ready' })).toBeVisible();

  const openList = () => player.getByRole('button', { name: /Show the whole routine/ }).click();
  await openList();
  await page.getByRole('button', { name: 'Add someone' }).click();
  // Back closes the sheet, not the player.
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await openList();
  await page.getByRole('button', { name: 'Add someone' }).click();
  await page.getByRole('button', { name: 'Bring Sam in' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(player.getByText('Sam')).toBeVisible();
  await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible();
  await openList();
  await expect(page.getByRole('button', { name: 'Add someone' })).toHaveCount(0);
});
