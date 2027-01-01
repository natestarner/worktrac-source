import { expect, test } from '@playwright/test';
import { addMemberLogin, loginAs, registerHousehold, setBillingPlan, setMemberVisibility } from './support/auth';
import { addOwnExercise, logSetButton, searchFor } from './support/exercises';
import { addPerson } from './support/people';
import { historyAction, closeHistoryMenu } from './support/history';
import { leaveAccountPages } from './support/accountPages';
import { call, householdWithProgram, programOnLog } from './support/programs';

// Pro's promise -- the one printed on the pricing page -- is that a trainer's clients do not see
// each other. The backend proves the route shapes (MemberPermissionsTest); what only a browser can
// prove is that the promise holds on the surfaces a client actually looks at.
//
// Two of those, and the second is the one that was genuinely leaking:
//
//   1. The person switcher. A private client must not find a sibling there.
//   2. ⚠️ THE EXERCISE PICKER. `exercises` are ACCOUNT-scoped, not person-scoped, so hiding a
//      sibling's SESSIONS said nothing about the NAMES they created. A client who entered
//      "Rehab -- post-op shoulder" had it surface in every other client's search, which is a
//      medical disclosure the account promised not to make.
//
// The fix filters the READ and never the write: CREATE_SHARED_RESOURCE stays granted to every
// member regardless of visibility, because creating an exercise is a durable offline write and a
// 403 on one of those is terminal -- it would discard the create AND every set queued behind its
// temp id. So this spec asserts both halves: the client can still create, and the sibling still
// cannot see it.
test.describe('Pro — private clients', () => {

  test('a client does not see a sibling client', async ({ page, request }) => {
    const ownerEmail = await registerHousehold(page, request, 'Nate');

    await addPerson(page, 'Sam');
    await addPerson(page, 'Alex');

    const sam = await addMemberLogin(page, request, ownerEmail, 'Sam', undefined, 'PRO');
    await addMemberLogin(page, request, ownerEmail, 'Alex', undefined, 'PRO');
    await setMemberVisibility(request, ownerEmail, false);

    await loginAs(page, sam.email, sam.password);

    // Neither the sibling client nor the trainer's own person. PersonPillBar hides itself entirely
    // below two visible people, so the whole switcher is gone rather than showing a lone chip.
    const chrome = page.locator('.app-chrome');
    await expect(chrome.getByRole('button', { name: 'Alex', exact: true })).toHaveCount(0);
    await expect(chrome.getByRole('button', { name: 'Nate', exact: true })).toHaveCount(0);

    // And their own screen is fully live -- private is not read-only.
    await page.getByRole('link', { name: 'History' }).click();
    await expect(await historyAction(page, 'Log a past workout')).toBeEnabled();
    await closeHistoryMenu(page);
  });

  test("a client's own exercise stays out of a sibling's catalogue", async ({ page, request }) => {
    const ownerEmail = await registerHousehold(page, request, 'Nate');

    await addPerson(page, 'Sam');
    await addPerson(page, 'Alex');

    const sam = await addMemberLogin(page, request, ownerEmail, 'Sam', undefined, 'PRO');
    const alex = await addMemberLogin(page, request, ownerEmail, 'Alex', undefined, 'PRO');
    await setMemberVisibility(request, ownerEmail, false);

    // A name no global row could collide with, and shaped like the disclosure this protects.
    const privateName = `Rehab Shoulder ${Date.now()}`;

    await loginAs(page, sam.email, sam.password);
    // The create itself must succeed: a member may always create a shared resource, private or not.
    await addOwnExercise(page, privateName);
    // Landing on the detail screen is how every other spec confirms the create actually took.
    await expect(logSetButton(page)).toBeVisible();

    await loginAs(page, alex.email, alex.password);
    await searchFor(page, privateName);
    await expect(page.getByRole('button', { name: privateName, exact: true })).toHaveCount(0);

    // ⚠️ The positive control, and it is not optional. The assertion above passes just as happily
    // when search is broken, when the picker never rendered, or when this login landed somewhere
    // else entirely -- every one of which would make the privacy claim untested rather than true.
    await searchFor(page, 'Barbell Bench Press');
    await expect(page.getByRole('button', { name: 'Barbell Bench Press', exact: true })).toBeVisible();
  });

  // Nate, 2027-01-01: a trainer can give a program to several clients at once, and each gets their own copy of it.
  test('a program started for two clients is one each, and neither sees the other', async ({ page, request }) => {
    const { signed, programId } = await householdWithProgram(page, request, 'Nate', {
      name: 'Zorp Strong',
      routines: { 'Push Day': ['Barbell Bench Press'] },
      weeks: [['Push Day'], ['Push Day']],
      started: false,
    });
    await addPerson(page, 'Sam');
    await addPerson(page, 'Alex');
    const { user: { email: ownerEmail } } = await call(request, signed, 'get', '/api/auth/me');
    const sam = await addMemberLogin(page, request, ownerEmail, 'Sam', undefined, 'PRO');
    await setMemberVisibility(request, ownerEmail, false);

    await page.locator('.app-chrome').getByRole('button', { name: 'Nate', exact: true }).click();
    await page.goto(`/app/routines/program/${programId}`);
    await page.getByRole('button', { name: 'Start program' }).click();
    const sheet = page.getByRole('dialog', { name: /Start/ });
    await sheet.getByRole('checkbox', { name: 'Nate' }).click();
    await sheet.getByRole('checkbox', { name: 'Sam' }).click();
    await sheet.getByRole('checkbox', { name: 'Alex' }).click();
    await sheet.getByRole('button', { name: 'Start program' }).click();
    await expect(sheet).toHaveCount(0);

    await loginAs(page, sam.email, sam.password);
    await expect(programOnLog(page, 'Zorp Strong')).toContainText('0 of 2 done');
    await expect(page.locator('body')).not.toContainText('Alex');
    const people: { id: number; name: string }[] = await call(request, signed, 'get', '/api/people');
    const copies = await Promise.all(['Sam', 'Alex'].map(async (name) => {
      const [program] = await call(request, signed, 'get', `/api/people/${people.find((p) => p.name === name)!.id}/programs`);
      return program.id;
    }));
    expect(new Set([...copies, programId]).size).toBe(3);
  });

  // Nate, 2027-01-01: from the trainer's own page, which an assistant can look at and not change.
  test("an assistant starts a client on the trainer's program", async ({ page, request }) => {
    const { signed, programId } = await householdWithProgram(page, request, 'Nate', {
      name: 'Zorp Strong',
      routines: { 'Push Day': ['Barbell Bench Press'] },
      weeks: [['Push Day'], ['Push Day']],
      started: false,
    });
    await addPerson(page, 'Jo');
    await addPerson(page, 'Sam');
    const { user: { email: ownerEmail } } = await call(request, signed, 'get', '/api/auth/me');
    const jo = await addMemberLogin(page, request, ownerEmail, 'Jo', undefined, 'PRO');
    const sam = await addMemberLogin(page, request, ownerEmail, 'Sam', undefined, 'PRO');
    await setMemberVisibility(request, ownerEmail, false);
    const people: { id: number; name: string }[] = await call(request, signed, 'get', '/api/people');
    await call(request, signed, 'put', `/api/account/logins/${people.find((p) => p.name === 'Jo')!.id}/role`, { role: 'MANAGER' });

    await loginAs(page, jo.email, jo.password);
    await page.locator('.app-chrome').getByRole('button', { name: 'Nate', exact: true }).click();
    await page.goto(`/app/routines/program/${programId}`);
    await page.getByRole('button', { name: 'Start for clients' }).click();
    const sheet = page.getByRole('dialog', { name: /Start/ });
    await expect(sheet.getByRole('checkbox', { name: 'Nate' })).toHaveCount(0);
    await sheet.getByRole('checkbox', { name: 'Sam' }).click();
    await sheet.getByRole('button', { name: 'Start program' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);

    await loginAs(page, sam.email, sam.password);
    await expect(programOnLog(page, 'Zorp Strong')).toContainText('0 of 2 done');
  });

  // Pro test pass, 2026-12-05. Three things a client saw that they shouldn't, all checked with NO
  // setMemberVisibility call, because a new Pro practice must START private:
  //   - a sibling's tag name in App Settings (tags are account-scoped, like exercises);
  //   - Plan & billing in their menu (the trainer's renewal date and client count);
  //   - the Clients list by its address.
  test('a new Pro practice starts private: tags, billing and the Clients list stay the trainer\'s', async ({ page, request }) => {
    const ownerEmail = await registerHousehold(page, request, 'Nate');
    await addPerson(page, 'Sam');
    await addPerson(page, 'Alex');
    const sam = await addMemberLogin(page, request, ownerEmail, 'Sam', undefined, 'PRO');
    const alex = await addMemberLogin(page, request, ownerEmail, 'Alex', undefined, 'PRO');

    const { apiUrl } = await (await request.get('/config.json')).json();
    const tagAs = async (email: string, password: string, name: string) => {
      const login = await request.post(`${apiUrl}/api/auth/login`, { data: { email, password } });
      const { token } = await login.json();
      const created = await request.post(`${apiUrl}/api/tags`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { name },
      });
      expect(created.status()).toBe(200);
    };
    const privateTag = `sam knee rehab ${Date.now()}`;
    const alexTag = `alex own tag ${Date.now()}`;
    const trainerTag = `nate block ${Date.now()}`;
    await tagAs(sam.email, sam.password, privateTag);
    await tagAs(ownerEmail, 'password123', trainerTag);
    await tagAs(alex.email, alex.password, alexTag);

    await loginAs(page, alex.email, alex.password);
    // In the app, not by address: a reload within a second of signing in can restore the screens saved
    // before it.
    await page.locator('.account-menu').getByRole('button').click();
    await page.getByRole('menuitem', { name: 'App settings' }).click();
    await page.getByRole('link', { name: /^Tags/ }).click();
    // Positive control: once Alex's own tag shows, the list on screen is the server's answer, and neither
    // Sam's tag nor one of the trainer's that is on nothing of Alex's may be in it.
    await expect(page.getByRole('button', { name: `Delete tag ${alexTag}` })).toBeVisible();
    await expect(page.getByText(trainerTag)).toHaveCount(0);
    await expect(page.getByText(privateTag)).toHaveCount(0);

    await leaveAccountPages(page);
    await page.locator('.account-menu').getByRole('button').click();
    await expect(page.getByRole('menuitem', { name: 'App settings' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Plan & billing' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.goto('/app/roster');
    await expect(page.getByText("This screen isn't part of your login", { exact: true })).toBeVisible();
    await page.goto('/app/billing');
    await expect(page.getByText("This screen isn't part of your login", { exact: true })).toBeVisible();
  });

  test('a Plus household cannot make its members private', async ({ page, request }) => {
    const ownerEmail = await registerHousehold(page, request, 'Nate');
    await setBillingPlan(request, ownerEmail, 'PLUS');

    const configResponse = await request.get('/config.json');
    const { apiUrl } = await configResponse.json();
    const login = await request.post(`${apiUrl}/api/auth/login`, {
      data: { email: ownerEmail, password: 'password123' },
    });
    const { token } = await login.json();

    const response = await request.put(`${apiUrl}/api/account/member-visibility`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { membersSeeEveryone: false },
    });

    // 409, not 403: the owner has MANAGE_HOUSEHOLD and is the right person to ask -- the household
    // is simply on a tier that does not sell this. "You could, on Pro" and "not you" are different
    // answers and the family tiers depend on the difference. Everyone on a Plus account sees
    // everyone, and that is a promise to the family, not an unbuilt feature.
    expect(response.status()).toBe(409);
  });
});
