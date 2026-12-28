import { Page, expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addOwnExercise } from './support/exercises';

// A how-to video on an exercise of your own (Nate, 2026-12-28): a pasted YouTube link, played before it is saved.
// What YouTube says about a link is the server's to ask, so the two requests that ask it are answered here, and no
// test ever reaches YouTube. Everything about a save, a share and an update is OwnExerciseVideoTest's and
// SharedExercisesTest's, against a real database.
//
// Adding one is online-only (useGatedMutation), and playing one in every connectivity mode is exercise-video.spec.ts's.

const EXERCISE = 'Landmine Goblet Squat';
const LINK = 'https://youtu.be/kX3sQm8LpZw?t=12';
const VIDEO = { provider: 'youtube', videoId: 'kX3sQm8LpZw', startSeconds: 12, sourceLabel: 'Jess Moreno', tall: false, shared: false };

async function answerForYouTube(page: Page) {
  let saved: object | null = null;
  const withVideo = (row: { name: string }) => (row.name === EXERCISE ? { ...row, video: saved } : row);
  await page.route('**/api/exercises', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, json: (await response.json()).map(withVideo) });
  });
  await page.route('**/api/exercises/video-lookup', (route) =>
    route.request().postDataJSON().link === LINK
      ? route.fulfill({ json: VIDEO })
      : route.fulfill({ status: 400, json: { status: 400, message: "That isn't a YouTube video link." } }),
  );
  await page.route('**/api/exercises/*/video', async (route) => {
    saved = route.request().postDataJSON().link ? VIDEO : null;
    await route.fulfill({ json: { id: Number(route.request().url().split('/').at(-2)), name: EXERCISE, video: saved } });
  });
  await page.route('**/embed/youtube.html**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Stub player</title><p>Stub player</p>' }),
  );
}

test('a how-to video is pasted, played, saved, and taken off again', async ({ page, request }) => {
  await answerForYouTube(page);
  await registerHousehold(page, request, 'Kinsale');
  await addOwnExercise(page, EXERCISE);
  const howTo = page.getByRole('button', { name: 'Show how-to video' });
  await expect(howTo).toHaveCount(0);

  await page.getByRole('button', { name: /^About this exercise/ }).click();
  await page.getByRole('button', { name: 'Add a how-to video' }).click();
  const form = page.getByRole('dialog', { name: 'Add a how-to video' });
  const field = form.getByLabel('YouTube link');
  await field.fill('instagram.com/reel/C9x2b');
  await expect(form.getByText("That isn't a YouTube video link.")).toBeVisible();
  await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();

  await field.fill(LINK);
  await form.getByRole('button', { name: 'Play the video' }).click();
  await expect(form.frameLocator('iframe').getByText('Stub player')).toBeVisible();
  await form.getByRole('button', { name: 'Save' }).click();

  const about = page.getByRole('dialog', { name: EXERCISE });
  await about.getByRole('button', { name: /Change the how-to video\. Jess Moreno on YouTube/ }).click();
  await page.getByRole('button', { name: 'Close' }).click(); // back to the muscles, not out of the sheet
  await about.getByRole('button', { name: 'Close' }).click();
  await howTo.click();
  await expect(page.getByText('Video: Jess Moreno on YouTube.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Report this video' })).toHaveCount(0); // it is their own
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: /^About this exercise/ }).click();
  await page.getByRole('button', { name: /Change the how-to video/ }).click();
  await page.getByRole('button', { name: 'Remove the video' }).click();
  await expect(about.getByRole('button', { name: 'Add a how-to video' })).toBeVisible();
  await about.getByRole('button', { name: 'Close' }).click();
  await expect(howTo).toHaveCount(0);
});
