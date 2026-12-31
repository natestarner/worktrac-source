import { expect, test, type Locator, type Page } from '@playwright/test';
import { makeCreator, registerHousehold } from './support/auth';
import { forEachConnectivityMode } from './support/parity';
import { call, signedIn, type Signed } from './support/programs';

// A creator's cover photo (Nate, December 28: each photo framed once, for its card and its page), through the real
// screens and a real JPEG, to another household's copy and back with "Update my copy".

const NAME = 'Zorp Legs';

// A picture the size a phone takes, drawn in the browser: four colored quarters, so a crop could be seen.
async function photo(page: Page, width = 3200, height = 2400): Promise<Buffer> {
  const data = await page.evaluate(([w, h]) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d')!;
    ['#b4552d', '#e8a24a', '#48433e', '#e9e4d6'].forEach((color, i) => {
      g.fillStyle = color;
      g.fillRect(((i % 2) * w) / 2, (Math.floor(i / 2) * h) / 2, w / 2, h / 2);
    });
    return canvas.toDataURL('image/png').split(',')[1];
  }, [width, height]);
  return Buffer.from(data, 'base64');
}

async function routineOf(request: Parameters<typeof signedIn>[1], signed: Signed): Promise<{ personId: number; routineId: number }> {
  const [{ id: personId }] = await call(request, signed, 'get', '/api/people');
  const catalog: { id: number; name: string }[] = await call(request, signed, 'get', '/api/exercises');
  const exerciseId = catalog.find((e) => e.name === 'Barbell Back Squat')!.id;
  const { id: routineId } = await call(request, signed, 'post', `/api/people/${personId}/routines`, { name: NAME, exercises: [{ exerciseId }] });
  return { personId, routineId };
}

// From the routines list, or from the routine's own page: both have the same ⋯.
async function openCoverSheet(page: Page, from = '/app/routines') {
  const item = page.getByRole('button', { name: /^Cover photo/ });
  // The list kept from before they were a creator can draw first, and an open menu keeps what it opened with.
  await expect(async () => {
    await page.goto(from);
    await page.getByRole('button', { name: new RegExp(`More.*${NAME}`) }).click();
    await expect(item).toBeVisible({ timeout: 3000 });
  }).toPass();
  await item.click();
  return page.getByRole('dialog', { name: 'Cover photo' });
}

async function chooseIn(page: Page, button: string, buffer: Buffer) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: button, exact: true }).click()]);
  await chooser.setFiles({ name: 'mine.png', mimeType: 'image/png', buffer });
}

const cover = (page: Page) => page.getByTestId('cover-photo').locator('img');
const drawn = (page: Page) => cover(page).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);

test('a creator adds, moves and removes a cover photo, and a copy follows only when its owner says so', async ({ page, request, browser }) => {
  test.setTimeout(90_000); // two households and a dozen page loads: 30 s alone, past the usual 45 beside other tests
  const email = await registerHousehold(page, request, 'Pat');
  const pat = await signedIn(page, request);
  const { personId, routineId } = await routineOf(request, pat);

  // Nobody is offered it until they are a creator.
  await page.goto('/app/routines');
  await page.getByRole('button', { name: new RegExp(`More.*${NAME}`) }).click();
  await expect(page.getByRole('button', { name: 'View progress' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Cover photo/ })).toHaveCount(0);
  await makeCreator(request, email);

  const sheet = await openCoverSheet(page);
  await expect(sheet.getByText('Until you add a photo, it shows the exercises.')).toBeVisible();
  await chooseIn(page, 'Choose a photo', await photo(page, 900, 700));
  await expect(sheet.getByRole('alert')).toContainText('too small');
  await chooseIn(page, 'Choose a photo', await photo(page));
  const framer = sheet.getByTestId('cover-framer');
  const before = await framer.locator('img').getAttribute('style');
  const box = (await framer.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 25, { steps: 4 });
  await page.mouse.up();
  const framed = await framer.locator('img').getAttribute('style');
  expect(framed).not.toBe(before);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Cover photo saved')).toBeVisible();

  // Its page shows it exactly as it was framed.
  await page.goto(`/app/routines/${routineId}`);
  await expect.poll(() => drawn(page)).toBe(true);
  expect(await cover(page).getAttribute('style')).toBe(framed);

  // So does the link, to somebody signed out, and the copy another household makes from it.
  const { code } = await call(request, pat, 'post', `/api/people/${personId}/routines/${routineId}/share`);
  const theirs = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const fran = await theirs.newPage();
  await fran.goto(`/r/${code}`);
  await expect.poll(() => drawn(fran)).toBe(true);
  await registerHousehold(fran, request, 'Fran', { throughScreens: true });
  await fran.goto(`/app/shared/${code}`);
  await fran.getByRole('button', { name: 'Add it for later' }).click();
  await expect(fran).toHaveURL(/\/app\/routines\/\d+$/);
  await expect(fran.locator('[data-settling]')).toHaveCount(0); // the cover has settled into the page
  await expect.poll(() => drawn(fran)).toBe(true);
  const first = await cover(fran).getAttribute('src');

  // Zoomed in: the same photo, framed again. Fran's stays until Fran takes it.
  const again = await openCoverSheet(page);
  await again.getByRole('slider', { name: 'Zoom' }).fill('2');
  const zoomed = await again.getByTestId('cover-framer').locator('img').getAttribute('style');
  await again.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Cover photo saved')).toBeVisible();
  await fran.reload();
  await expect(fran.getByRole('button', { name: /See what changed/ })).toBeVisible();
  expect(await cover(fran).getAttribute('src')).toBe(first);
  await fran.getByRole('button', { name: /See what changed/ }).click();
  await expect(fran.getByRole('dialog').getByText('Cover photo')).toBeVisible();
  await fran.getByRole('button', { name: 'Update my copy' }).click();
  await expect.poll(() => cover(fran).getAttribute('style')).toBe(zoomed);

  // Taken off, from the routine's own page this time, it goes from Pat's and stays on Fran's, with nothing
  // to update.
  const last = await openCoverSheet(page, `/app/routines/${routineId}`);
  await last.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('dialog', { name: 'Remove cover photo?' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Cover photo removed')).toBeVisible();
  await page.goto(`/app/routines/${routineId}`);
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
  await expect(cover(page)).toHaveCount(0);
  await fran.reload();
  await expect.poll(() => drawn(fran)).toBe(true);
  await expect(fran.getByRole('button', { name: /See what changed/ })).toHaveCount(0);
  await theirs.close();
});

// A laptop's window is shorter than the sheet, and the wheel over the photo zooms it instead of scrolling.
test('Save is in view in a short window, and the photo fills its page', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 620 });
  const email = await registerHousehold(page, request, 'Pat');
  await makeCreator(request, email);
  const { routineId } = await routineOf(request, await signedIn(page, request));
  const sheet = await openCoverSheet(page);
  await chooseIn(page, 'Choose a photo', await photo(page, 1600, 900));
  await expect(sheet.getByText(/^(Scroll|Pinch) to zoom, then drag$/)).toBeVisible(); // Pinch on a touch screen
  const save = sheet.getByRole('button', { name: 'Save' });
  await expect(save).toBeInViewport({ ratio: 1 });
  await save.click();
  await expect(page.getByText('Cover photo saved')).toBeVisible();
  await page.goto(`/app/routines/${routineId}`);
  const width = async (of: Locator) => Math.round((await of.boundingBox())!.width);
  await expect.poll(() => drawn(page)).toBe(true);
  expect(await width(page.getByTestId('cover-photo'))).toBe(await width(page.locator('.routine-page-bar')));
});

// The photo is there, or the drawings are where it can't load. Never an empty box, never a page that waits for it.
forEachConnectivityMode<{ routineId: number }>('a routine with a cover photo always opens with a picture and its steps', {
  async setup(page, request) {
    const email = await registerHousehold(page, request, 'Pat');
    await makeCreator(request, email);
    const signed = await signedIn(page, request);
    const { personId, routineId } = await routineOf(request, signed);
    const jpeg = Buffer.from(
      await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [1600, 900];
        return canvas.toDataURL('image/jpeg').split(',')[1];
      }),
      'base64',
    );
    const added = await request.post(`${signed.apiUrl}/api/people/${personId}/routines/${routineId}/cover?x=0.5&y=0.5&zoom=1`, {
      headers: { ...signed.headers, 'Content-Type': 'image/jpeg' },
      data: jpeg,
    });
    expect(added.status(), await added.text()).toBe(204);
    await page.goto('/app/routines');
    await page.reload();
    await expect(page.getByText(NAME)).toBeVisible();
    return { routineId };
  },

  async act(page) {
    await page.getByRole('button', { name: NAME, exact: true }).click();
  },

  async assert(page) {
    await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
    await expect(page.getByText('Barbell Back Squat', { exact: true })).toBeVisible();
    await expect(async () => {
      // Counted and read in one go. Once the photo has failed the drawings take its place, and drawn() would wait
      // for a photo that is gone, for the rest of the test.
      const photoShown = await cover(page).evaluateAll(
        (images: HTMLImageElement[]) => images.length === 1 && images[0].complete && images[0].naturalWidth > 0,
      );
      const drawings = await page.locator('.routine-page-strip').count();
      expect(photoShown || drawings === 1).toBe(true);
    }).toPass();
  },
});
