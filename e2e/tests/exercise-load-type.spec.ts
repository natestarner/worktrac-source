import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addOwnExercise, addWeightButton, addedWeightField } from './support/exercises';

// A household's OWN exercise: "Measured in" on Add exercise (Weight & reps, the default; Bodyweight;
// Time) decides how its first set asks for a weight, and Customize switches Weight & reps <->
// Bodyweight later. The library half and every connectivity mode are parity-first-set-weight.spec.ts.

test.describe('your own exercise\'s load type', () => {
  test('defaults to Weight & reps: the first set asks for a weight', async ({ page, request }) => {
    await registerHousehold(page, request, 'Odile');
    await addOwnExercise(page, 'Hip Thrust Machine');

    await expect(page.getByRole('button', { name: 'Enter a weight' })).toBeDisabled();
    await expect(page.getByRole('textbox', { name: 'Weight (lb)' })).toHaveValue('');
  });

  test('chosen as Bodyweight, the first set needs no weight, and the box opens at 0', async ({ page, request }) => {
    await registerHousehold(page, request, 'Odile');
    await page.getByRole('button', { name: '+ Add your own exercise' }).click();
    await page.getByPlaceholder('Exercise name').fill('Zorp Dip');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: 'Bodyweight', exact: true }).check();
    await dialog.getByRole('button', { name: 'Add', exact: true }).last().click();

    // A bodyweight move shows no weight box until "+ Add weight" (Duet loop 5, N32); the set logs 0.
    await expect(addWeightButton(page)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Added (lb)' })).toHaveCount(0);
    await expect(await addedWeightField(page)).toHaveValue('0');
    await expect(page.getByRole('button', { name: 'Log set' })).toBeEnabled();
  });

  test('the added weight box stays open when the new exercise finishes saving', async ({ page, request }) => {
    await registerHousehold(page, request, 'Odile');
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/api\/exercises$/, async (route) => {
      if (route.request().method() === 'POST') await held;
      await route.continue();
    });
    await page.getByRole('button', { name: '+ Add your own exercise' }).click();
    await page.getByPlaceholder('Exercise name').fill('Zorp Dip');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: 'Bodyweight', exact: true }).check();
    await dialog.getByRole('button', { name: 'Add', exact: true }).last().click();

    const added = await addedWeightField(page);
    await expect(added).toBeVisible();
    release();
    // Customize needs the real id, so it is enabled once the create has synced.
    await expect(page.getByRole('button', { name: 'Customize this exercise' })).toBeEnabled();
    await expect(added).toBeVisible();
  });

  test('can be switched to Bodyweight later in Customize', async ({ page, request }) => {
    await registerHousehold(page, request, 'Odile');
    await addOwnExercise(page, 'Zorp Row');
    await expect(page.getByRole('button', { name: 'Enter a weight' })).toBeDisabled();

    // Customize is enabled once the create has synced (it needs a real id).
    const customize = page.getByRole('button', { name: 'Customize this exercise' });
    await expect(customize).toBeEnabled();
    await customize.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', { name: 'Weight & reps', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await sheet.getByRole('button', { name: 'Bodyweight', exact: true }).click();
    await expect(sheet.getByRole('button', { name: 'Bodyweight', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await sheet.getByRole('button', { name: 'Close' }).click();

    // A bodyweight move shows no weight box until "+ Add weight" (Duet loop 5, N32); the set logs 0.
    await expect(addWeightButton(page)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Added (lb)' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Log set' })).toBeEnabled();

    // It stuck on the SERVER, which is what every other device reads. Asked directly rather than by
    // reloading: the catalog cache is written to the device at most once a second, so a reload in
    // that window shows the copy from before (the same accepted gap as a muscles edit).
    const { apiUrl } = await (await page.request.get('/config.json')).json();
    const token = await page.evaluate(() => localStorage.getItem('workout-tracker-token'));
    await expect
      .poll(async () => {
        const rows = await (await page.request.get(`${apiUrl}/api/exercises`, {
          headers: { Authorization: `Bearer ${token}` },
        })).json();
        return rows.find((e: { name: string }) => e.name === 'Zorp Row')?.loadType;
      })
      .toBe('bodyweight');
  });

  // The create's own refresh of the catalog, asked for before the switch and answered after it, put the
  // old row back: the screen went on asking for a weight (nightly on lower, 2026-12-26). Held here so
  // it always lands last.
  test('stays switched when an older catalog read answers after the switch', async ({ page, request }) => {
    await registerHousehold(page, request, 'Odile');
    let release!: () => void;
    const switched = new Promise<void>((resolve) => (release = resolve));
    let held = false;
    await page.route(/\/api\/exercises(\?|$)/, async (route) => {
      if (route.request().method() !== 'GET' || held) return route.fallback();
      held = true;
      const answer = await route.fetch();
      await switched;
      await route.fulfill({ response: answer }).catch(() => {}); // the app may have dropped it by now
    });

    await addOwnExercise(page, 'Zorp Row');
    const customize = page.getByRole('button', { name: 'Customize this exercise' });
    await expect(customize).toBeEnabled();
    await expect.poll(() => held).toBe(true);
    await customize.click();
    const sheet = page.getByRole('dialog');
    const saved = page.waitForResponse((r) => r.url().endsWith('/load-type') && r.request().method() === 'PUT');
    await sheet.getByRole('button', { name: 'Bodyweight', exact: true }).click();
    await (await saved).finished();
    release();
    await sheet.getByRole('button', { name: 'Close' }).click();

    await expect(addWeightButton(page)).toBeVisible();
    // Long enough for the held answer to be read and drawn, had it been kept.
    await page.waitForTimeout(1000);
    await expect(addWeightButton(page)).toBeVisible();
  });

  // iPhone SE width. "Measured in" was one segmented row whose three labels wrapped and ran together
  // at this size; now each choice is its own row. Asserted as STRUCTURE (three stacked boxes, none
  // overlapping, all inside the dialog), never as "this label fits" -- that depends on the font.
  // Muscles worked starts folded to one row, so the dialog opens short.
  test('at phone width, the three measures are separate rows and the muscles start folded', async ({ page, request }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await registerHousehold(page, request, 'Odile');
    await page.getByRole('button', { name: '+ Add your own exercise' }).click();
    const dialog = page.getByRole('dialog');
    const group = dialog.getByRole('radiogroup', { name: 'Measured in' });
    await expect(group.getByRole('radio')).toHaveCount(3);
    await expect(dialog.getByRole('radio', { name: 'Weight & reps', exact: true })).toBeChecked();

    const panel = await dialog.boundingBox();
    const rows = [];
    for (const name of ['Weight & reps', 'Bodyweight', 'Time']) {
      const box = await group.locator('label').filter({ has: page.getByRole('radio', { name, exact: true }) }).boundingBox();
      expect(box).not.toBeNull();
      rows.push(box!);
    }
    for (const [i, row] of rows.entries()) {
      expect(row.height).toBeGreaterThanOrEqual(44);
      expect(row.x).toBeGreaterThanOrEqual(panel!.x);
      expect(row.x + row.width).toBeLessThanOrEqual(panel!.x + panel!.width + 0.5);
      if (i > 0) expect(row.y).toBeGreaterThanOrEqual(rows[i - 1].y + rows[i - 1].height);
    }

    const muscles = dialog.getByRole('button', { name: 'Muscles worked', exact: true });
    await expect(muscles).toHaveAttribute('aria-expanded', 'false');
    await expect(dialog.getByRole('button', { name: 'Legs', exact: true })).toHaveCount(0);
    await muscles.click();
    // Opened, the picker is INSIDE the card that holds the row, so it reads as the row's contents
    // rather than as more of the form: its body areas fall within the card's box.
    const card = muscles.locator('xpath=..');
    const legs = card.getByRole('button', { name: 'Legs', exact: true });
    await expect(legs).toBeVisible();
    // A drawn card, not just a wrapper: the first cut's wrapper enclosed the picker too, unbordered,
    // and it read as loose form content.
    await expect(card).toHaveCSS('border-top-style', 'solid');
    await expect(card).not.toHaveCSS('border-top-width', '0px');
    const cardBox = (await card.boundingBox())!;
    const legsBox = (await legs.boundingBox())!;
    expect(legsBox.x).toBeGreaterThanOrEqual(cardBox.x);
    expect(legsBox.x + legsBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 0.5);
    expect(legsBox.y + legsBox.height).toBeLessThanOrEqual(cardBox.y + cardBox.height + 0.5);
  });
});
