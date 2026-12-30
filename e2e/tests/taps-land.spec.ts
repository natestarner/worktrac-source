import { expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { holdNetwork } from './support/faults';
import { logSetButton, pickExercise } from './support/exercises';

// A tap does what it was aimed at: nothing under the finger is swapped or moved between looking and tapping.
// The first is about the app opening on a slow answer; the second is layout alone, the same in every
// connectivity mode.

test('a tab pressed while Huddle finishes opening opens, though the page changed under the finger', async ({ page, request }) => {
  await registerHousehold(page, request, 'Opal');
  const tab = page.getByRole('link', { name: 'History' });
  await expect(tab).toBeVisible();
  // Nothing remembered of who is signed in, so opening waits for the server.
  await page.evaluate(() => localStorage.removeItem('worktrac-auth-snapshot'));
  const me = await holdNetwork(page, /\/api\/auth\/me$/);
  await page.reload();
  await expect.poll(() => me.held()).toBeGreaterThan(0);
  await expect(page.locator('.person-pill')).toHaveCount(0);

  const box = (await tab.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const answered = page.waitForResponse(/\/api\/auth\/me$/);
  me.release();
  await answered;
  await page.waitForTimeout(500); // a slow press: the app is ready before it ends
  await page.mouse.up();

  await expect(page).toHaveURL(/\/app\/history$/);
  await expect(page.locator('.person-pill').first()).toBeVisible();
  await expect(page).toHaveURL(/\/app\/history$/);
});

for (const width of [320, 360, 390]) {
  test(`Log set stays where it is as the weight is entered and grows longer, at ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 800 });
    await registerHousehold(page, request, 'Lena');
    await pickExercise(page, 'Barbell Bench Press');
    const weight = page.getByRole('textbox', { name: /^Weight \(/ });
    const top = () => logSetButton(page).evaluate((button) => Math.round(button.getBoundingClientRect().top + window.scrollY));
    await expect(logSetButton(page)).toBeVisible();
    const empty = await top();
    for (const typed of ['175', '172.5', '1172.5']) {
      await weight.fill(typed);
      await weight.blur();
      await expect(weight).toHaveValue(typed === '1172.5' ? /1,?172\.5/ : typed);
      await expect.poll(top, { message: `at ${typed}` }).toBe(empty);
    }
  });
  test(`Log set doesn't move when the numbers of a new exercise arrive late, at ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 800 });
    await registerHousehold(page, request, 'Lena');
    const summary = await holdNetwork(page, /\/exercises\/\d+\/summary/);
    await pickExercise(page, 'Barbell Bench Press');
    await expect.poll(() => summary.held()).toBeGreaterThan(0);
    const top = () => logSetButton(page).evaluate((button) => Math.round(button.getBoundingClientRect().top + window.scrollY));
    await expect(page.getByText('No sets yet')).toHaveCount(0);
    const waiting = await top();
    summary.release();
    await expect(page.getByText('No sets yet')).toBeVisible();
    expect(await top()).toBe(waiting);
  });
}
