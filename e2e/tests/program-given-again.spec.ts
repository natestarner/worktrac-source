import { expect, test } from '@playwright/test';
import { registerHousehold, setBillingPlan } from './support/auth';
import { addPerson } from './support/people';
import { call, signedIn } from './support/programs';

// A client stopped the program a trainer gave them, which "keeps your place". Given it again they carry on there, beside
// somebody who begins (Nate, 2027-01-02).
test('a program given again to a client who stopped it goes on where they were', async ({ page, request }) => {
  const email = await registerHousehold(page, request, 'Tess');
  await setBillingPlan(request, email, 'PRO');
  await addPerson(page, 'Casey');
  await addPerson(page, 'Drew');
  const signed = await signedIn(page, request);
  const people: { id: number; name: string }[] = await call(request, signed, 'get', '/api/people');
  const [tess, casey, drew] = ['Tess', 'Casey', 'Drew'].map((name) => `/api/people/${people.find((p) => p.name === name)!.id}`);
  const id = (path: string) => Number(path.split('/').pop());
  const [exercise] = await call(request, signed, 'get', '/api/exercises');
  const routine = await call(request, signed, 'post', `${tess}/routines`, { name: 'Zorp Day', exercises: [{ exerciseId: exercise.id }] });
  const program = await call(request, signed, 'post', `${tess}/programs`, { name: 'Zorp Plan', timesAround: 1, workouts: [1, 2, 3].map((week) => ({ week, routineId: routine.id })) });
  await call(request, signed, 'post', `${tess}/programs/${program.id}/start`, { personIds: [id(casey)] });
  const [copy] = await call(request, signed, 'get', `${casey}/programs`);
  await call(request, signed, 'post', `${casey}/programs/${copy.id}/entries`, { key: `zorp-${copy.id}`, kind: 'DONE', lap: 1, workoutId: copy.workouts[0].id });
  await call(request, signed, 'post', `${casey}/programs/${copy.id}/stop`);

  await page.goto(`/app/routines/program/${program.id}`);
  await page.locator('.person-pill-scroll').getByRole('button', { name: /\bTess\b/ }).click();
  await page.goto(`/app/routines/program/${program.id}`);
  await page.getByRole('button', { name: 'Start program' }).click();
  const sheet = page.getByRole('dialog', { name: 'Start Zorp Plan' });
  await sheet.getByRole('checkbox', { name: 'Tess' }).uncheck();
  await sheet.getByRole('checkbox', { name: 'Casey' }).check();
  await expect(sheet.getByText('Carries on after 1 of 3.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: /^Start at/ })).toContainText('Where they stopped');
  await sheet.getByRole('checkbox', { name: 'Drew' }).check();
  await expect(sheet.getByRole('button', { name: /^Start at/ })).toContainText('Week 1');
  await sheet.getByRole('button', { name: 'Start program' }).click();
  await expect(sheet).toHaveCount(0);

  const [again] = await call(request, signed, 'get', `${casey}/programs`);
  expect([again.id, again.mine.endedAt, again.mine.entries.map((e: { kind: string }) => e.kind)]).toEqual([copy.id, null, ['DONE']]);
  const [drews] = await call(request, signed, 'get', `${drew}/programs`);
  expect(drews.mine.entries).toEqual([]);
});
