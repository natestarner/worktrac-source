import { expect, test, type Page } from '@playwright/test';
import { addMemberLogin, loginAs, registerHousehold, setEarlyAccess } from './support/auth';
import { addPerson } from './support/people';
import { call, programOnLog, signedIn } from './support/programs';

// A program's routine started for somebody on one phone is offered on that person's own phone wherever the
// program offers it: beside its Start, which would make a second copy of the same workout. The parity of
// following itself is parity-follow-along.spec.ts.

const PROGRAM = 'Zorp Plan';
const ROUTINE = 'Zorp Day';
const BENCH = 'Barbell Bench Press';

const player = (page: Page) => page.getByRole('region', { name: 'Routine player' });
const join = (page: Page) => page.getByRole('button', { name: 'Join Nate on their phone' });

test('a program’s workout somebody started for you is joined from the program', async ({ page, request }, info) => {
  test.setTimeout(info.timeout * 2);
  const nate = await page.context().browser()!.newContext({ baseURL: info.project.use.baseURL });
  const natePage = await nate.newPage();
  const owner = await registerHousehold(natePage, request, 'Nate');
  await addPerson(natePage, 'Sam');
  for (const feature of ['family_routines', 'timed_routines'] as const) await setEarlyAccess(request, owner, feature);
  const sam = await addMemberLogin(natePage, request, owner, 'Sam');
  const signed = await signedIn(natePage, request);
  const people: { id: number; name: string }[] = await call(request, signed, 'get', '/api/people');
  const id = (name: string) => people.find((p) => p.name === name)!.id;
  const bench = (await call(request, signed, 'get', '/api/exercises')).find((e: { name: string }) => e.name === BENCH);
  const routine = await call(request, signed, 'post', `/api/people/${id('Nate')}/routines`, {
    name: ROUTINE, family: true, routineType: 'timed',
    exercises: [{ exerciseId: bench.id, stepMode: 'until_done', section: 'main' }],
  });
  const program = await call(request, signed, 'post', `/api/people/${id('Nate')}/programs`, {
    name: PROGRAM, timesAround: 1, workouts: [{ week: 1, routineId: routine.id }, { week: 2, routineId: routine.id }],
  });
  await call(request, signed, 'post', `/api/people/${id('Nate')}/programs/${program.id}/start`, { personIds: [id('Nate'), id('Sam')] });

  await natePage.goto('/app/log');
  await natePage.locator('.person-pill-scroll').getByRole('button', { name: /\bNate\b/ }).click();
  await programOnLog(natePage, PROGRAM).getByRole('button', { name: `Start ${ROUTINE}` }).click();
  const ask = natePage.getByRole('dialog', { name: "Who's doing this?" });
  await ask.getByRole('checkbox', { name: 'Sam' }).check();
  await ask.getByRole('button', { name: 'Start for 2' }).click();
  await expect(player(natePage)).toBeVisible();

  await loginAs(page, sam.email, sam.password);
  await page.goto('/app/log');
  await expect(programOnLog(page, PROGRAM).getByRole('button', { name: 'Join Nate on their phone' })).toBeVisible({ timeout: 20000 });
  await expect(join(page)).toHaveCount(1);
  await page.goto('/app/routines');
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Programs', exact: true }).click();
  await expect(page.getByText(PROGRAM, { exact: true }).first()).toBeVisible();
  await expect(join(page)).toBeVisible({ timeout: 20000 });
  await page.goto(`/app/routines/program/${program.id}`);
  await expect(join(page)).toBeVisible({ timeout: 20000 });
  // And from the workout's own page, where Start asks (Duet, 2027-01-01, R10).
  await page.getByRole('button', { name: ROUTINE, exact: true }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'See the routine' }).click();
  await page.waitForResponse((r) => r.url().includes('/routine-groups') && r.ok(), { timeout: 20000 });
  await page.getByRole('button', { name: `Start ${ROUTINE}` }).click();
  await page.getByRole('dialog', { name: 'Nate is doing this now' }).getByRole('button', { name: 'Join' }).click();
  await expect(player(page)).toBeVisible({ timeout: 20000 });
  await expect(player(page).getByRole('button', { name: 'Leave', exact: true })).toBeVisible();
  await nate.close();
});
