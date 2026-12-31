import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { pickExercise } from './support/exercises';
import { addPerson } from './support/people';
import { leaveAppSettings, openAppSetting } from './support/appSettings';
import { leaveAccountPages } from './support/accountPages';

// How far one tap of the Log screen's +/- moves the weight and the time is a per-person preference,
// configured for every person together in Settings -- the same shape as the rest timer, and for the
// same reason (a household member training at 2.5 lb jumps and one training at 10 lb are both
// right). It is persisted server-side, not per device, which is what the reload below proves.
//
// The defaults are the numbers these steps were hardcoded to before they became a preference, so an
// account that never opens this screen behaves exactly as it did.
// Plus and minus buttons is its own page in App settings since Duet loop 5 (N14).
async function openAppSettings(page) {
  await leaveAccountPages(page);
  await openAppSetting(page, 'Plus and minus buttons');
}

// Clicks a pill and waits for the write to actually land before returning. The pill is
// `disabled={busy || !online}` for the length of the request (AppSettingsTab.jsx), so waiting for
// it to become enabled again is a real signal the gated write settled -- not a fixed pause.
//
// Against local loopback this never mattered: the round trip was fast enough that the very next
// navigation always landed after refreshPeople() had already resolved. Against a real network
// (lower) it does not resolve in time, and a caller that clicks then immediately navigates away
// reads back the PRE-write value -- discovered as lower's own e2e-tests job failing 3/3 while the
// local suite passed 6/6 (both runs against the same commit).
async function setStepperPill(page, name) {
  const pill = page.getByRole('button', { name });
  await pill.click();
  await expect(pill).toBeEnabled();
}

const weightValue = (page) =>
  page.locator('.stepper-row:has(input[aria-label^="Weight"], input[aria-label^="Added"])').locator('.stepper-value');
const timeValue = (page) =>
  page.locator('.stepper-row:has(input[aria-label="Time"])').locator('.stepper-value');

test.describe('Stepper increments', () => {
  test('the weight step defaults to 2.5 and follows what Settings is set to', async ({ page, request }) => {
    await registerHousehold(page, request, 'Sloane');
    await pickExercise(page, 'Barbell Bench Press');

    // A brand-new exercise has no prefill, so the draft starts blank and logs as 0.
    await page.getByTitle('Increase Weight (lb)').click();
    await expect(weightValue(page)).toHaveValue('2.5');

    await openAppSettings(page);
    await setStepperPill(page, 'Weight step 10 lb for Sloane');
    await leaveAppSettings(page);

    await expect(weightValue(page)).toHaveValue('2.5');
    await page.getByTitle('Increase Weight (lb)').click();
    await expect(weightValue(page)).toHaveValue('12.5');
  });

  test('the choice is stored account-side, not on the device', async ({ page, request }) => {
    await registerHousehold(page, request, 'Marlowe');

    await openAppSettings(page);
    await setStepperPill(page, 'Time step 30s for Marlowe');

    // A reload throws away every in-memory copy; the value has to come back from the server.
    // It reloads onto Settings, which is where we were, so step back out to the Log tab.
    await page.reload();
    await leaveAccountPages(page);
    await page.getByRole('link', { name: 'Log', exact: true }).click();

    await pickExercise(page, 'Wall Sit');
    await expect(timeValue(page)).toHaveValue('0:30');
    await page.getByTitle('Increase Time').click();
    await expect(timeValue(page)).toHaveValue('1:00');
  });

  test('one person’s step does not become everybody’s', async ({ page, request }) => {
    await registerHousehold(page, request, 'Odessa');

    // A second person, so there are two rows to tell apart.
    await addPerson(page, 'Rune');

    await openAppSettings(page);
    await setStepperPill(page, 'Weight step 10 lb for Odessa');
    await leaveAppSettings(page);

    // Both people get their own controls, on the one screen. Which one is SELECTED is not
    // asserted here -- the pills carry no pressed state -- so the proof is what each person's
    // stepper actually does below.
    await openAppSettings(page);
    await expect(page.getByRole('button', { name: 'Weight step 10 lb for Odessa' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Weight step 2.5 lb for Rune' })).toBeVisible();
    await leaveAppSettings(page);

    // Explicit rather than assumed: adding a person must not silently decide who is active.
    await page.locator('.person-pill-scroll').getByRole('button', { name: 'Odessa', exact: true }).click();
    await pickExercise(page, 'Barbell Bench Press');
    await page.getByTitle('Increase Weight (lb)').click();
    await expect(weightValue(page)).toHaveValue('10');

    await page.locator('.person-pill-scroll').getByRole('button', { name: 'Rune', exact: true }).click();
    await pickExercise(page, 'Barbell Bench Press');
    await page.getByTitle('Increase Weight (lb)').click();
    await expect(weightValue(page)).toHaveValue('2.5');
  });

  // A 320px phone, or a bigger one with Android's larger display size: five Time pills beside their
  // label ran through the card's right edge there, and by a few pixels at 360px.
  test('the step pills stay inside their card on a narrow phone', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await openAppSettings(page);

    for (const width of [280, 320, 360, 375, 390]) {
      await page.setViewportSize({ width, height: 640 });
      await expect(async () => {
        const at = await page.evaluate(() => {
          const card = document.querySelector('[role="group"][aria-label="Time"]')!.closest('.card')!;
          const edge = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
          const boxes = [...card.querySelectorAll('.seg, .seg-item')];
          return {
            pills: card.querySelectorAll('.seg-item').length,
            out: Math.max(...boxes.map((b) => b.getBoundingClientRect().right - edge)),
            sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
        expect(at.pills).toBe(9);
        expect(at.out, `${width}px: a step control sticks out of the card`).toBeLessThanOrEqual(0);
        expect(at.sideways, `${width}px: the page scrolls sideways`).toBeLessThanOrEqual(0);
      }).toPass({ timeout: 5000 });
    }
  });

  test('a weight is held to what the database can store, and the field says so', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jamie');
    await pickExercise(page, 'Barbell Bench Press');
    // DECIMAL(6,2): 12000 would be refused by the server, which would end the queued set's retries.
    await weightValue(page).fill('12000');
    await weightValue(page).press('Enter');
    await expect(weightValue(page)).toHaveValue('9999.99');
    await expect(page.getByText('Up to 9,999.99', { exact: true })).toBeVisible();
  });
});
