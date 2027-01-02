import { expect, test, type Page, type TestInfo } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { addMemberLogin, loginAs, registerHousehold, setEarlyAccess } from './support/auth';
import { addPerson } from './support/people';
import { call, signedIn } from './support/programs';
import { finishPage, finishRoutine } from './support/timed';

// Leaving a routine done together never doubles what was done (Duet, 2027-01-02, D4, D5, D15). Following itself, in
// every connectivity mode, is parity-follow-along.spec.ts.

const ROUTINE = 'Zorp Together';
// Without a weight, so nothing is missing at the end.
const FIRST = 'Push-up';
const SECOND = 'Plank';

const player = (page: Page) => page.getByRole('region', { name: 'Routine player' });
const join = (page: Page) => page.getByRole('button', { name: 'Join Nate on their phone' });
// "Add someone", in the routine's own list: there only while somebody could be added.
async function offersToAdd(page: Page) {
  await player(page).getByRole('button', { name: /Show the whole routine/ }).click();
  const list = page.getByRole('dialog', { name: ROUTINE });
  await expect(list).toBeVisible();
  const offered = await list.getByRole('button', { name: 'Add someone' }).count();
  await list.getByRole('button', { name: 'Close' }).click();
  return offered > 0;
}
const liveList = (page: Page) => page.waitForResponse((r) => r.url().endsWith('/routine-groups/live') && r.ok(), { timeout: 20000 });

// Nate's phone playing it, for Sam too when ticked, and Sam signed in on `page`.
async function playing(page: Page, request: APIRequestContext, info: TestInfo, { withSam }: { withSam: boolean }) {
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
  const catalog: { id: number; name: string }[] = await call(request, signed, 'get', '/api/exercises');
  await call(request, signed, 'post', `/api/people/${id('Nate')}/routines`, {
    name: ROUTINE, family: true, routineType: 'timed',
    exercises: [FIRST, SECOND].map((name) => ({ exerciseId: catalog.find((e) => e.name === name)!.id, stepMode: 'until_done', section: 'main' })),
  });
  await natePage.goto('/app/routines');
  await natePage.locator('.person-pill-scroll').getByRole('button', { name: /\bNate\b/ }).click();
  await natePage.getByRole('button', { name: `Start ${ROUTINE}` }).click();
  const ask = natePage.getByRole('dialog', { name: "Who's doing this?" });
  if (withSam) await ask.getByRole('checkbox', { name: 'Sam' }).check();
  await ask.getByRole('button', { name: /^Start/ }).click();
  await player(natePage).getByRole('button', { name: new RegExp(`^Start now ${FIRST}`) }).click();
  await loginAs(page, sam.email, sam.password);
  await page.goto('/app/routines');
  await expect(join(page)).toBeVisible({ timeout: 20000 });
  return { nate, natePage };
}

test('who left and saved isn’t asked to join again, nor offered to be added back', async ({ page, request }, info) => {
  const { nate, natePage } = await playing(page, request, info, { withSam: false });
  expect(await offersToAdd(natePage)).toBe(true);
  await join(page).click();
  await expect(player(page).getByRole('heading', { name: FIRST })).toBeVisible();
  await page.waitForTimeout(6000); // past the first 5 seconds, or the step counts as skipped
  await player(natePage).getByRole('button', { name: /^Done, continue to / }).click();
  await expect(player(page).getByRole('heading', { name: SECOND })).toBeVisible({ timeout: 15000 });
  await player(page).getByRole('button', { name: 'Leave', exact: true }).click();
  await page.getByRole('dialog', { name: `Leave ${ROUTINE}?` }).getByRole('button', { name: 'Leave', exact: true }).click();
  await finishRoutine(page);

  const asked = liveList(page);
  await page.goto('/app/log');
  await asked;
  await page.waitForTimeout(500);
  await expect(join(page)).toHaveCount(0);
  const again = liveList(page);
  await page.goto('/app/routines');
  await again;
  await expect(page.getByRole('button', { name: `Start ${ROUTINE}` })).toBeVisible();
  await expect(join(page)).toHaveCount(0);

  // Sam is the only other person there is.
  await expect(player(natePage).getByText(/^Sam · Left/)).toBeVisible({ timeout: 15000 });
  expect(await offersToAdd(natePage)).toBe(false);
  await nate.close();
});

test('“Start mine” takes them off the phone they were ticked on', async ({ page, request }, info) => {
  const { nate, natePage } = await playing(page, request, info, { withSam: true });
  await page.getByRole('button', { name: `Start ${ROUTINE}` }).click();
  await page.getByRole('dialog', { name: 'Nate is doing this now' }).getByRole('button', { name: 'Start mine' }).click();
  await expect(player(page).getByRole('button', { name: 'End', exact: true })).toBeVisible();
  await expect(player(natePage).getByText(/^Sam · Left/)).toBeVisible({ timeout: 15000 });
  await natePage.waitForTimeout(6000);
  await player(natePage).getByRole('button', { name: /^Done, continue to / }).click();
  await player(natePage).getByRole('button', { name: 'End', exact: true }).click();
  await natePage.getByRole('dialog').getByRole('button', { name: 'End', exact: true }).click();
  await expect(finishPage(natePage)).toBeVisible();
  await expect(finishPage(natePage).getByText('Sam saves on their own phone.')).toBeVisible();
  await nate.close();
});
