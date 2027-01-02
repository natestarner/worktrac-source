import { expect, test } from '@playwright/test';
import { addMemberLogin, loginAs, registerHousehold } from './support/auth';
import { addWeight, openBodyWeight, turnOnBodyWeight } from './support/bodyWeight';

// Adults only, and private (Nate, 2026-12-26). The server's half is BodyWeightTest.
test('body weight is seen by that person and whoever logs for them, and off means gone', async ({ page, request }) => {
  const owner = await registerHousehold(page, request, 'Tamsin');
  await page.getByRole('button', { name: '+ Add person' }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Sam');
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Tamsin', exact: true }).click();

  // Not in the menu until somebody turns it on.
  await page.locator('.account-menu').getByRole('button').click();
  await expect(page.getByRole('menuitem', { name: 'Profile' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Body weight' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await turnOnBodyWeight(page, 'Tamsin');
  await openBodyWeight(page);
  await addWeight(page, '150.5');
  await expect(page.getByTestId('body-weight-figure')).toHaveText('150.5 lb');

  // Somebody else in the household: on this page, only that it isn't on.
  await page.getByRole('button', { name: 'Sam', exact: true }).click();
  await expect(page.getByText('Body weight is off for Sam')).toBeVisible();

  // Sam's own sign-in sees Tamsin's workouts, never the weight.
  const member = await addMemberLogin(page, request, owner, 'Sam');
  await loginAs(page, member.email, member.password);
  await page.getByRole('button', { name: 'Tamsin', exact: true }).click();
  await page.goto('/app/body-weight');
  await expect(page.getByText('This is private')).toBeVisible();
  await expect(page.getByText('150.5')).toHaveCount(0);
  // And can't call themselves an adult.
  await page.getByRole('button', { name: 'Sam', exact: true }).click();
  await expect(page.getByText('It’s for adults, and only shows once Tamsin turns it on.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open App settings' })).toHaveCount(0);
});

test('turning body weight off deletes the weights', async ({ page, request }) => {
  await registerHousehold(page, request, 'Tamsin');
  await turnOnBodyWeight(page, 'Tamsin');
  await openBodyWeight(page);
  await addWeight(page, '150.5');

  await page.goto('/app/settings/body-weight');
  await page.getByRole('switch', { name: 'Tamsin' }).click();
  await page.getByRole('dialog').getByRole('button').last().click();
  await expect(page.getByRole('switch', { name: 'Tamsin' })).not.toBeChecked();
  // The closed question takes its step back in the history a moment later, which cuts off a page opened right then.
  await expect(() => page.goto('/app/body-weight')).toPass();
  await expect(page.getByText('Body weight is off for Tamsin')).toBeVisible();
});
