import { expect, Page, test } from '@playwright/test';
import { addMemberLogin, loginAs, registerHousehold } from './support/auth';
import { addPerson } from './support/people';

async function openClients(page: Page) {
  await page.locator('.account-menu').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Clients' }).click();
}

// A trainer's reminder, through the browser. ClientReminderTest covers who may be told and how often;
// what only a browser proves is that the bell is on the right rows, doesn't open the client the way the
// rest of the row does, and that both sides see what the other did.
test('a trainer reminds a client from the roster, once a day', async ({ page, request }) => {
  const ownerEmail = await registerHousehold(page, request, 'Riley');
  await addPerson(page, 'Casey');
  // On Pro, and Casey (not Drew) has a login. Both are out of band: the reload shows the plan, and
  // adding Drew after it refreshes the roster, which a reload alone may restore from before the login
  // (pro-roster.spec.ts says why).
  await addMemberLogin(page, request, ownerEmail, 'Casey', undefined, 'PRO');
  await page.reload();
  await addPerson(page, 'Drew');
  await openClients(page);

  const bell = page.getByRole('button', { name: 'Remind Casey' });
  await expect(bell).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remind Drew' })).toHaveCount(0);

  await bell.click();
  const dialog = page.getByRole('dialog', { name: 'Remind Casey?' });
  await expect(dialog.getByText('Riley sent you a reminder')).toBeVisible();
  await dialog.getByRole('button', { name: 'Send reminder' }).click();
  await expect(page.getByText('Reminder sent to Casey')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Casey was reminded today' })).toBeVisible();
  await expect(page).toHaveURL(/\/app\/roster$/);

  // Remembered by the server, not just by this screen: adding someone fetches the roster again.
  await page.reload();
  await addPerson(page, 'Sam');
  await openClients(page);
  await expect(page.getByText('Reminded today')).toBeVisible();
  await expect(bell).toHaveCount(0);
});

// The switch the email's "Turn these off" link opens, and what the trainer then sees.
test('a client turns trainer reminders off, and their trainer sees it', async ({ browser, page, request }) => {
  const ownerEmail = await registerHousehold(page, request, 'Riley');
  await addPerson(page, 'Casey');
  const { email, password } = await addMemberLogin(page, request, ownerEmail, 'Casey', undefined, 'PRO');

  const theirs = await browser.newContext();
  const client = await theirs.newPage();
  await loginAs(client, email, password);
  await client.goto('/app/settings/reminders');
  const reminders = client.getByRole('switch', { name: 'Reminders' });
  await expect(reminders).toBeChecked();
  await reminders.click();
  await expect(reminders).not.toBeChecked();
  await client.reload();
  await expect(reminders).not.toBeChecked();
  await theirs.close();

  await page.reload();
  await addPerson(page, 'Drew');
  await openClients(page);
  await expect(page.getByRole('img', { name: 'Casey has turned off reminders' })).toBeVisible();
});
