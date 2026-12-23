import { expect, test } from '@playwright/test';
import { addMemberLogin, registerHousehold } from './support/auth';
import { addPerson } from './support/people';

// A trainer's reminder, through the browser. ClientReminderTest covers who may be told and how often;
// what only a browser proves is that the bell is on the right rows, doesn't open the client the way the
// rest of the row does, and that a second reminder is refused in words.
test('a trainer reminds a client from the roster, once a day', async ({ page, request }) => {
  const ownerEmail = await registerHousehold(page, request, 'Riley');
  await addPerson(page, 'Casey');
  // On Pro, and Casey (not Drew) has a login. Both are out of band: the reload shows the plan, and
  // adding Drew after it refreshes the roster, which a reload alone may restore from before the login
  // (pro-roster.spec.ts says why).
  await addMemberLogin(page, request, ownerEmail, 'Casey', undefined, 'PRO');
  await page.reload();
  await addPerson(page, 'Drew');
  await page.locator('.header-bar').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Clients' }).click();

  const bell = page.getByRole('button', { name: 'Remind Casey' });
  await expect(bell).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remind Drew' })).toHaveCount(0);

  await bell.click();
  const dialog = page.getByRole('dialog', { name: 'Remind Casey?' });
  await expect(dialog.getByText('Riley sent you a reminder')).toBeVisible();
  await dialog.getByRole('button', { name: 'Send reminder' }).click();
  await expect(page.getByText('Reminder sent to Casey')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Casey was reminded' })).toBeVisible();
  await expect(page).toHaveURL(/\/app\/roster$/);

  // A new visit offers the bell again, and the server is what says no.
  await page.reload();
  await bell.click();
  await dialog.getByRole('button', { name: 'Send reminder' }).click();
  await expect(page.getByText('Casey already got a reminder in the last day. Try again tomorrow.')).toBeVisible();
});
