import { Page, expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { backToPicker, closeSearch, logSetButton, pickExercise, searchFor } from './support/exercises';
import { turnOnMuscleHighlighter } from './support/muscleMap';

// The four muscles the body art library has no outline for -- neck, hip flexors, abductors,
// adductors -- are drawn by Huddle's own outlines (frontend/src/components/exercise/bodyOutlines.js).
// They used to be listed in text and silently left off the body, so picking "Neck" for a new
// exercise drew nothing.
//
// Not a parity spec: nothing here touches the network beyond what parity-exercise-about.spec.ts
// already covers across every mode (the muscles ride on the cached catalog; the art is a build
// asset). This pins that the outlines are drawn and shaded at all, on both bodies, and that the
// library outlines they replace are cut back rather than shaded over them.

const FRONT = 'Front of the body';
const BACK = 'Back of the body';

// The library sets a shaded outline's strength as its inline opacity: 0.8 for a main muscle, 0.35
// for a helper, 0 for the rest.
async function shading(page: Page, body: string, muscleId: string) {
  return page
    .getByRole('img', { name: body })
    .locator(`.mm-muscle-layer path[data-muscle-id="${muscleId}"]`)
    .first()
    .evaluate((el) => (el as SVGElement).style.opacity)
    .catch(() => null);
}

async function isCut(page: Page, body: string, muscleId: string) {
  return page
    .getByRole('img', { name: body })
    .locator(`.mm-muscle-layer path[data-muscle-id="${muscleId}"]`)
    .first()
    .evaluate((el) => el.hasAttribute('clip-path'));
}

async function showBody(page: Page, gender: 'male' | 'female') {
  await page.getByRole('button', { name: `Show a ${gender} body` }).click();
}

test.beforeEach(async ({ page, request }) => {
  await registerHousehold(page, request, 'Kenmare');
  await turnOnMuscleHighlighter(page);
});

test('a new exercise that works the neck shades the neck on both bodies', async ({ page }) => {
  await page.getByRole('button', { name: '+ Add your own exercise' }).click();
  const dialog = page.getByRole('dialog');
  // Shares no movement word with the library, so no muscles are suggested and Neck starts unpicked.
  await dialog.getByPlaceholder('Exercise name').fill('Qwerty Zorp');
  await dialog.getByRole('button', { name: 'Muscles worked', exact: true }).click();
  await dialog.getByRole('button', { name: 'Shoulders and back', exact: true }).click();
  await dialog.getByRole('button', { name: 'Neck: not worked' }).click();
  await dialog.getByRole('button', { name: 'Add', exact: true }).last().click();
  await expect(logSetButton(page)).toBeVisible();

  await page.getByRole('button', { name: 'About this exercise: works Neck' }).click();
  await expect.poll(() => shading(page, FRONT, 'sternocleidomastoid')).toBe('0.8');
  await showBody(page, 'female');
  await expect.poll(() => shading(page, FRONT, 'sternocleidomastoid_female')).toBe('0.8');
});

test('hip adduction and abduction shade the inner and outer hip, and only them', async ({ page }) => {
  await searchFor(page, 'Machine Hip Adduction');
  await expect(page.getByRole('button', { name: 'Machine Hip Adduction', exact: true })).toBeVisible();
  await closeSearch(page);

  await pickExercise(page, 'Machine Hip Adduction');
  await page.getByRole('button', { name: /^About this exercise: works Adductors/ }).click();
  await expect.poll(() => shading(page, FRONT, 'adductors_front')).toBe('0.8');
  await expect.poll(() => shading(page, BACK, 'adductors_back')).toBe('0.8');
  // The library's quadriceps outline covers the inner thigh too; it is cut back, and unshaded.
  expect(await shading(page, FRONT, 'quadriceps')).toBe('0');
  expect(await isCut(page, FRONT, 'quadriceps')).toBe(true);
  await page.getByRole('button', { name: 'Close' }).click();

  await backToPicker(page);
  await pickExercise(page, 'Machine Hip Abduction');
  await page.getByRole('button', { name: /^About this exercise: works Abductors/ }).click();
  await expect.poll(() => shading(page, FRONT, 'tensor_fasciae_latae')).toBe('0.8');
  await expect.poll(() => shading(page, BACK, 'gluteus_medius')).toBe('0.8');
  // Glutes help: shaded lighter, with gluteus medius cut out of the library's glutes outline.
  await expect.poll(() => shading(page, BACK, 'glutes')).toBe('0.35');
  expect(await isCut(page, BACK, 'glutes')).toBe(true);

  await showBody(page, 'female');
  await expect.poll(() => shading(page, FRONT, 'tensor_fasciae_latae_female')).toBe('0.8');
  await expect.poll(() => shading(page, BACK, 'gluteus_medius_female')).toBe('0.8');
});
