import { test, expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addPerson } from './support/people';
import { dismissPrCelebration, pickExercise, setStepper, tapLogSet } from './support/exercises';

// The weight and reps buttons spilled out of their card on a phone turned sideways and in a half-width
// window (Duet, 2026-12-25). One household, every size. (Trends' five measures on one row at 390px was
// found in the same round and isn't asserted: whether they fit depends on the runner's font, see
// prs-controls-layout.spec.ts.)
const SIZES = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 667, height: 375 },
  { width: 702, height: 689 },
  { width: 1024, height: 768 },
];

// How far any stepper button sticks out of the card, and how far the page scrolls sideways.
const spill = (page: Page) =>
  page.evaluate(() => {
    const card = document.querySelector('.log-entry-card')!.getBoundingClientRect();
    const buttons = [...document.querySelectorAll('.log-entry-card .stepper-circle-btn')].map((b) => b.getBoundingClientRect());
    return {
      buttons: buttons.length,
      out: Math.max(...buttons.map((b) => Math.max(card.left - b.left, b.right - card.right))),
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });

test('the weight and reps buttons stay in their card at every size', async ({ page, request }) => {
  await registerHousehold(page, request, 'Jamie');
  await pickExercise(page, 'Barbell Bench Press');
  await setStepper(page, 'Weight', 135);
  await tapLogSet(page);
  await dismissPrCelebration(page);
  await expect(page.getByText('Set 1')).toBeVisible();

  for (const size of SIZES) {
    await page.setViewportSize(size);
    await expect(async () => {
      const at = await spill(page);
      expect(at.buttons).toBe(4);
      expect(at.out, `${size.width}x${size.height}: a button sticks out of the card`).toBeLessThanOrEqual(0);
      expect(at.sideways, `${size.width}x${size.height}: the page scrolls sideways`).toBeLessThanOrEqual(0);
    }).toPass({ timeout: 5000 });
  }
});

// It was cut off at BOTH ends of the button ("et for Maximiliana-Jo"), because Button's own wrapper grew
// with the words. The "…" is CSS, so what is checked is the words' box: inside the button, and clipped.
test('a very long first name ends in "…" on Log set, and stays on the button', async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await registerHousehold(page, request, 'Sam');
  await addPerson(page, 'Maximiliana-Josephine');
  await pickExercise(page, 'Plank');
  const button = page.locator('.log-set-button');
  await expect(button).toContainText('Log set for Maximiliana-Josephine');
  const at = await button.evaluate((el) => {
    const label = el.querySelector('.log-set-label')!;
    const [b, l] = [el.getBoundingClientRect(), label.getBoundingClientRect()];
    return { left: l.left - b.left, right: b.right - l.right, clipped: label.scrollWidth > label.clientWidth };
  });
  expect(at.left).toBeGreaterThan(0);
  expect(at.right).toBeGreaterThan(0);
  expect(at.clipped).toBe(true);

  // Start timer sits above it, shorter, so there is one big button and not two.
  const timer = await page.getByRole('button', { name: 'Start timer' }).boundingBox();
  expect(timer!.height).toBeLessThan((await button.boundingBox())!.height);
});
