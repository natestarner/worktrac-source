import { expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { call, signedIn } from './support/programs';

const BENCH = 'Barbell Bench Press';

// Somebody edits the routine on another device while you lift: what is on screen for this set stays put, so
// Log set saves what you read. The new numbers are there from the next set.
test('a routine edited elsewhere leaves the set on screen alone', async ({ page, request }) => {
  await registerHousehold(page, request, 'Nate');
  const signed = await signedIn(page, request);
  const [{ id: personId }] = await call(request, signed, 'get', '/api/people');
  const bench = (await call(request, signed, 'get', '/api/exercises')).find((e: { name: string }) => e.name === BENCH);
  const step = (targetWeight: number, targetReps: number) => ({ exerciseId: bench.id, targetWeight, targetUnit: 'lb', targetReps, targetSets: [], targetSetCount: 3 });
  const routine = await call(request, signed, 'post', `/api/people/${personId}/routines`, { name: 'Zorp Day', exercises: [step(60, 8)] });
  const stepId = routine.exercises[0].id;
  await page.clock.install();
  await page.reload();
  await page.getByRole('button', { name: /^Start Zorp Day/ }).click();
  const weight = page.getByRole('textbox', { name: /^Weight/ });
  await expect(weight).toHaveValue('60');
  await call(request, signed, 'put', `/api/people/${personId}/routines/${routine.id}`, { name: 'Zorp Day', exercises: [{ id: stepId, ...step(95, 5) }] });
  // Coming back to the app after a minute reads the routines again.
  await page.clock.fastForward(61_000);
  const fresh = page.waitForResponse((r) => r.url().includes(`/people/${personId}/routines?`) && r.request().method() === 'GET');
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await fresh;
  await page.waitForTimeout(500);
  await expect(weight).toHaveValue('60');
  await page.getByRole('button', { name: /^Log set/ }).click();
  await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
  await expect(weight).toHaveValue('95');
});
