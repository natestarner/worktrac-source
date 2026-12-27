import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { forEachConnectivityMode } from './support/parity';
import { call, signedIn } from './support/programs';

// A timed routine remembers the weight typed in its review, and offers a little more when it was easy or when they
// lift heavier outside it. Both are one queued write (RAISE_TARGET), and the routine on this device shows it at once,
// so the next time through opens at the new weight with no signal. Log keeps to what they lift outside it.

const NAME = 'Zorp Weights';
const BENCH = 'Barbell Bench Press';

async function play(page: Page) {
  await page.getByRole('link', { name: 'Routines' }).click();
  await page.getByRole('button', { name: `Start ${NAME}` }).click();
  const player = page.getByRole('region', { name: 'Routine player' });
  await expect(player.getByRole('heading', { name: BENCH })).toBeVisible({ timeout: 15_000 });
  return player;
}

forEachConnectivityMode<{ personId: number }>('a timed routine opens at the weight kept from last time, in every mode', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Petra');
    const signed = await signedIn(page, request);
    const [{ id: personId }] = await call(request, signed, 'get', '/api/people');
    const catalog: { id: number; name: string }[] = await call(request, signed, 'get', '/api/exercises');
    const exerciseId = catalog.find((e) => e.name === BENCH)!.id;
    // Three days ago, on its own.
    const at = Date.now() - 3 * 86_400_000;
    await call(request, signed, 'post', `/api/people/${personId}/live-sets`, {
      exerciseId,
      weight: 150,
      reps: 12,
      unit: 'lb',
      idempotencyKey: crypto.randomUUID(),
      clientLoggedAt: new Date(at).toISOString(),
    });
    await call(request, signed, 'post', `/api/people/${personId}/sessions/live/end`, { endedAt: new Date(at + 600_000).toISOString() });
    await call(request, signed, 'post', `/api/people/${personId}/routines`, {
      name: NAME,
      routineType: 'timed',
      exercises: [{ exerciseId, stepMode: 'countdown', durationSeconds: 60 }],
    });
    await page.reload();
    await page.getByRole('link', { name: 'Routines' }).click();
    await expect(page.getByText(NAME, { exact: true })).toBeVisible();
    return { personId };
  },

  async navigate(page) {
    await page.getByRole('link', { name: 'Routines' }).click();
  },

  async act(page) {
    const player = await play(page);
    await page.waitForTimeout(6_000); // past the first five seconds: a step left sooner counts as skipped
    await player.getByRole('button', { name: 'End', exact: true }).click();
    await page.getByRole('dialog', { name: `End ${NAME}?` }).getByRole('button', { name: 'End' }).click();
    const review = page.getByRole('region', { name: 'Routine review' });
    await review.getByRole('button', { name: new RegExp(`^${BENCH}`) }).click();
    const sheet = page.getByRole('dialog', { name: BENCH });
    await sheet.getByLabel('Weight', { exact: false }).first().fill('100');
    await sheet.getByLabel('Reps', { exact: true }).fill('10');
    await sheet.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(review.getByRole('switch', { name: 'Remember these weights' })).toBeChecked();
    await expect(review.getByText(/^You did 150 lb × 12 on /)).toBeVisible();
    await review.getByRole('button', { name: `${BENCH}: try 102.5 lb next time` }).click();
    await expect(review.getByText('102.5 lb next time')).toBeVisible();
    await review.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('dialog', { name: 'End this workout?' }).getByRole('button', { name: 'End workout' }).click();
    await page.getByRole('dialog', { name: 'Workout done' }).getByRole('button', { name: 'Just me' }).click();
    await page.keyboard.press('Escape');
  },

  // Mode-independent: this IS the parity claim. The weight is there to pick up, with no reps planned.
  async assert(page) {
    const player = await play(page);
    await expect(player.getByText('102.5 lb', { exact: true })).toBeVisible();
    // Left at once, so nothing was done and there is nothing to review.
    await player.getByRole('button', { name: 'End', exact: true }).click();
    await page.getByRole('dialog', { name: `End ${NAME}?` }).getByRole('button', { name: 'End' }).click();
    await expect(player).toBeHidden();

    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await page.getByRole('button', { name: new RegExp(BENCH) }).first().click();
    await expect(page.getByLabel('Weight (lb)')).toHaveValue('150');
  },

  async afterReconnect(page, { personId }) {
    const signed = await signedIn(page, page.request);
    await expect(async () => {
      const [routine] = await call(page.request, signed, 'get', `/api/people/${personId}/routines`);
      expect(routine.exercises[0]).toMatchObject({ targetWeight: 102.5, targetReps: null, targetUnit: 'lb' });
    }).toPass({ timeout: 20_000 });
  },
});
