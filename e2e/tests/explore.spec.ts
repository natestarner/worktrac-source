import { expect, test, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { showMyRoutines } from './support/exercises';
import { call, signedIn } from './support/programs';

// What Nate found in Explore on a phone, December 29, 2026: a refresh went back to Routines, and a cover photo
// stopped partway and stayed that way.

const PHOTOS = 'https://huddlephotoslower.blob.core.windows.net/photos';

// Which of Explore's are switched on is each environment's, so this one's gallery is its own.
async function openExplore(page: Page, request: Parameters<typeof signedIn>[1]) {
  const cover = { small: `${PHOTOS}/zorp-600.jpg`, large: `${PHOTOS}/zorp.jpg`, width: 1600, height: 900, framings: {} };
  const steps = [{ exerciseName: 'Plank', trackingType: 'duration', primaryMuscles: ['abs'] }];
  const shared = { code: 'ZoRp123456', name: 'Zorp Core', routineType: 'standard', rounds: 1, sharedBy: 'Huddle', cover, exercises: steps };
  await page.route('**/api/gallery', (route) => route.fulfill({ json: { creator: { key: 'huddle', name: 'Huddle' }, programs: [], routines: [shared] } }));
  await page.route('**/api/shared/ZoRp123456', (route) => route.fulfill({ json: shared }));

  await registerHousehold(page, request, 'Pat');
  const signed = await signedIn(page, request);
  const [{ id: personId }] = await call(request, signed, 'get', '/api/people');
  const [{ id: exerciseId }] = await call(request, signed, 'get', '/api/exercises');
  // With a routine of their own, the tab opens on Routines.
  await call(request, signed, 'post', `/api/people/${personId}/routines`, { name: 'Zorp Mine', exercises: [{ exerciseId }] });
  await page.goto('/app/routines');
  await expect(page.getByText('Zorp Mine')).toBeVisible();
  await page.getByRole('button', { name: 'Explore', exact: true }).click();
  await expect(card(page)).toBeVisible();
}

const card = (page: Page) => page.getByRole('button', { name: 'Zorp Core', exact: true });

test('a refresh, Back from a card and another tab all come back to Explore', async ({ page, request }) => {
  await page.context().route(`${PHOTOS}/**`, (route) => route.abort());
  await openExplore(page, request);
  await page.reload();
  await expect(card(page)).toBeVisible();
  await expect(page.getByText('Zorp Mine')).toHaveCount(0);

  await card(page).click();
  await expect(page.getByRole('heading', { name: 'Zorp Core' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '← Routines' }).click();
  await expect(card(page)).toBeVisible();

  const tab = (name: string) => page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name });
  await tab('History').click();
  await tab('Routines').click();
  await expect(card(page)).toBeVisible();
  await showMyRoutines(page);
  await expect(page.getByText('Zorp Mine')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test('a cover photo whose download gets stuck is asked for again, and shows', async ({ page, request }) => {
  const jpeg = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [600, 338];
      return canvas.toDataURL('image/jpeg').split(',')[1];
    }),
    'base64',
  );
  // The first ask never ends and never fails. The second is the same photo.
  // From the context: on a build the service worker is who asks.
  await page.context().route(`${PHOTOS}/**`, async (route) => {
    if (!route.request().url().includes('?')) return;
    await route.fulfill({ contentType: 'image/jpeg', headers: { 'Access-Control-Allow-Origin': '*' }, body: jpeg });
  });
  await openExplore(page, request);
  const photo = page.getByTestId('cover-photo').locator('img');
  await expect(photo).toHaveClass('is-coming');
  await expect(photo).not.toHaveClass('is-coming', { timeout: 15_000 });
  expect(await photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(600);
});
