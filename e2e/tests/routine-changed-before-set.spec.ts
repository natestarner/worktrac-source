import { expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration } from './support/exercises';
import { call, finishRoutine, householdWithProgram, programOnLog, signedIn } from './support/programs';

const BENCH = 'Barbell Bench Press';
const CHANGED = 'This routine was just changed. Check the numbers before you log.';

// Somebody changes the routine on another device just after it was started: the boxes have the new numbers, and the
// screen says so until a set is logged (Nate, 2027-01-02). And what is typed and never logged goes with its workout.
test('a routine changed before the first set is said, and an unlogged number ends with its workout', async ({ page, request }) => {
  await registerHousehold(page, request, 'Nate');
  const signed = await signedIn(page, request);
  const [{ id: personId }] = await call(request, signed, 'get', '/api/people');
  const bench = (await call(request, signed, 'get', '/api/exercises')).find((e: { name: string }) => e.name === BENCH);
  const step = (targetWeight: number) => ({ exerciseId: bench.id, targetWeight, targetUnit: 'lb', targetReps: 5, targetSets: [], targetSetCount: 3 });
  const routine = await call(request, signed, 'post', `/api/people/${personId}/routines`, { name: 'Zorp Day', exercises: [step(155)] });
  await page.clock.install();
  await page.goto('/app/routines');
  await page.getByRole('button', { name: /^Start Zorp Day/ }).click();
  const weight = page.getByRole('textbox', { name: /^Weight/ });
  await expect(weight).toHaveValue('155');
  await expect(page.getByText(CHANGED)).toHaveCount(0);

  await call(request, signed, 'put', `/api/people/${personId}/routines/${routine.id}`, { name: 'Zorp Day', exercises: [{ id: routine.exercises[0].id, ...step(165) }] });
  // Coming back to the app after a minute reads the routines again.
  await page.clock.fastForward(61_000);
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText(CHANGED)).toBeVisible();
  await expect(weight).toHaveValue('165');
  await page.getByRole('button', { name: /^Log set/ }).click();
  await expect(page.getByText(CHANGED)).toHaveCount(0);
  await dismissPrCelebration(page);

  await weight.fill('300');
  await weight.press('Enter');
  await page.getByRole('region', { name: /^Routine: / }).getByRole('button', { name: 'End routine' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'End routine & workout' }).click();
  await page.getByRole('dialog', { name: 'Workout done' }).getByRole('button', { name: 'Done', exact: true }).click();
  await page.goto('/app/routines');
  await page.getByRole('button', { name: /^Start Zorp Day/ }).click();
  await expect(weight).toHaveValue('165');
});

// Ended on a phone that didn't start it, one's own program's workout would stay "Next".
test('ending one’s own program’s workout on another phone says where it is ticked', async ({ page, request }, info) => {
  test.setTimeout(info.timeout * 2);
  const { personId } = await householdWithProgram(page, request, 'Nate', { name: 'Zorp Plan', routines: { 'Zorp Day': [BENCH] }, weeks: [['Zorp Day'], ['Zorp Day']] });
  const other = await page.context().browser()!.newContext({ baseURL: info.project.use.baseURL, storageState: await page.context().storageState() });
  await programOnLog(page, 'Zorp Plan').getByRole('button', { name: 'Start Zorp Day' }).click();
  const saved = page.waitForResponse((r) => r.url().includes(`/people/${personId}/`) && r.url().includes('sets') && r.request().method() === 'POST');
  const here = await finishRoutine(page);
  await saved;
  const LINE = 'End it on the phone it was started on, so it’s ticked in your program.';
  await expect(here).toBeVisible();
  await expect(here.getByText(LINE)).toHaveCount(0);

  const phone = await other.newPage();
  await phone.goto('/app/log');
  await phone.getByRole('button', { name: 'End workout' }).first().click();
  await expect(phone.getByRole('dialog').getByText(LINE)).toBeVisible();
  await other.close();
});
