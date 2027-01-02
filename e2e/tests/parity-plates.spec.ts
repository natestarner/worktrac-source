import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { pickExercise, setStepper } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// PARITY spec: which plates go on the bar, across online / lie-fi / hard-offline / pinned-offline from one
// assertion body. The household's plates and this person's bar are saved online first; what goes on for the
// weight on screen is worked out on the device, so How-to shows it the same with no signal.

const EXERCISE = 'Barbell Bench Press';

const load = (page: Page) => page.getByRole('dialog', { name: EXERCISE }).getByRole('region', { name: 'Load the bar' });

async function howTo(page: Page, weight: number) {
  await setStepper(page, 'Weight', weight);
  await page.getByRole('button', { name: 'Show how-to video' }).click();
}

async function close(page: Page) {
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

forEachConnectivityMode<void>('How-to shows the plates for the weight on screen, from this household’s own', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Tamsin');
    await pickExercise(page, EXERCISE);

    // A full gym set and an ordinary bar until somebody says otherwise.
    await howTo(page, 185);
    await expect(load(page).getByText('Each side · 185 lb with your 45 lb bar')).toBeVisible();
    await expect(load(page).getByRole('img', { name: 'On each side, from the inside out: 45, 25 pounds' })).toBeVisible();
    await close(page);

    // Their own: a 35 lb bar, one pair of each plate, two of 5 lb, no 45s, and a pair of 0.5 lb change plates.
    await page.getByRole('button', { name: 'Customize this exercise' }).click();
    await page.getByRole('button', { name: /Household.s plates/ }).click();
    await page.getByRole('button', { name: 'What we own' }).click();
    await page.getByRole('button', { name: 'One pair fewer of 45 lb' }).click();
    await page.getByRole('button', { name: /^Small plates/ }).click();
    await page.getByRole('button', { name: 'One pair more of 0.5 lb' }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('button', { name: /Household.s plates/ })).toContainText('What we own');
    const bar = page.getByRole('textbox', { name: 'Your bar (lb)' });
    await bar.fill('35');
    await bar.press('Enter');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  },

  async navigate(page) {
    // Entering a mode can reload back to the picker.
    if (!(await page.getByRole('button', { name: 'Show how-to video' }).isVisible())) await pickExercise(page, EXERCISE);
  },

  async act(page) {
    await howTo(page, 135);
  },

  async assert(page) {
    // 50 a side with no 45s.
    await expect(load(page).getByText('Each side · 135 lb with your 35 lb bar')).toBeVisible();
    await expect(load(page).getByRole('img', { name: 'On each side, from the inside out: 35, 10, 5 pounds' })).toBeVisible();
    await close(page);

    await howTo(page, 136);
    await expect(load(page).getByRole('img', { name: 'On each side, from the inside out: 35, 10, 5, 0.5 pounds' })).toBeVisible();
    await close(page);

    // More than these plates make.
    await howTo(page, 225);
    await expect(load(page).getByText('Each side · 201 lb, the closest to 225 your plates can make')).toBeVisible();
    await close(page);

    await howTo(page, 35);
    await expect(load(page).getByText('Just your 35 lb bar')).toBeVisible();
    await close(page);
  },
});
