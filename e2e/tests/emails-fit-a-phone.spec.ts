import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// No email may scroll sideways on a phone. Six of the seven once had a card fixed at 600px, and the first
// fix reached only the one that was reported (Nate, 2026-12-26). So this measures every template there is,
// read from the backend's own files: a new one is covered the day it is added. What each email says, and
// that every one uses the shared frame, is EveryEmailTest (backend).
//
// Needs no stack, only a browser: mail apps can't be driven from here, so this is the layout they are given.
const DIR = join(__dirname, '../../backend/src/main/resources/templates/email');
const FRAME = 'frame.html';
const bodies = readdirSync(DIR).filter((name) => name.endsWith('.html') && name !== FRAME);

const LONG_NAME = 'Montgomery-' + 'Fitzgerald'.repeat(9);
const LONG_LINK = 'https://app.example.com/join?t=' + 'Ab3'.repeat(40);
const KNOWN: Record<string, string> = {
  LOGO_URL: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
  CODE_PART_1: '482',
  CODE_PART_2: '917',
  EXPIRATION_MINUTES: '15',
};

// Every other blank gets the worst it could hold: a long name and a bare link, neither with a place to break.
function email(body: string) {
  return readFileSync(join(DIR, FRAME), 'utf8')
    .replace('{{CONTENT}}', readFileSync(join(DIR, body), 'utf8'))
    .replace(/<link[^>]*>/g, '')
    .replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, name) => KNOWN[name] ?? (name.endsWith('_URL') ? LONG_LINK : `${LONG_NAME} ${LONG_LINK}`));
}

test('there are emails to measure', () => {
  expect(bodies.length).toBeGreaterThanOrEqual(3);
});

for (const body of bodies) {
  test(`${body} never scrolls sideways, down to a 320px phone`, async ({ page }) => {
    const html = email(body);
    const largeText = html.replace(/font-size:(\d+)px/g, (_, px) => `font-size:${Number(px) * 1.5}px`);
    // Some mail apps drop the <style> block, so the layout can't depend on it.
    const noStyles = html.replace(/<style>[\s\S]*?<\/style>/, '');

    for (const [what, source] of Object.entries({ html, largeText, noStyles })) {
      for (const width of [320, 402]) {
        await page.setViewportSize({ width, height: 700 });
        await page.setContent(source);
        const measured = await page.evaluate(() => {
          const card = document.querySelector('.email-card')!;
          const edge = card.getBoundingClientRect().right;
          return {
            page: document.documentElement.scrollWidth,
            // `overflow: hidden` on the card would hide a cut-off word from the page's own width.
            past: [...card.querySelectorAll('*')].filter((el) => el.getBoundingClientRect().right > edge + 1).length,
          };
        });
        expect(measured, `${what} at ${width}px`).toEqual({ page: width, past: 0 });
      }
    }
  });
}

test('a code stays on one line at 320px, and copies as its six digits', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.setContent(email('code.html'));
  const [first, second] = [page.getByText('482', { exact: true }), page.getByText('917', { exact: true })];
  expect((await first.boundingBox())!.y).toBe((await second.boundingBox())!.y);
  const copied = await page.evaluate(() => {
    const half = [...document.querySelectorAll('span')].find((el) => el.textContent === '482')!;
    getSelection()!.selectAllChildren(half.parentElement!);
    return getSelection()!.toString();
  });
  expect(copied.replace(/\D/g, '')).toBe('482917');
});
