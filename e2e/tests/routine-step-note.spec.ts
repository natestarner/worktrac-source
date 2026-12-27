import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';

// A step note on a routine's own page (Duet loop 3, S1 and round 2's F3/F4 and low 4): a quiet line
// UNDER the step's row, never squeezed beside its time. On a phone it runs the full width from the
// picture's edge; on an iPad it starts under the exercise's name. Its line breaks are kept. jsdom
// lays nothing out, so only a browser can check where it sits.

const NOTE = 'Elbows at 45 degrees.\nFull lockout at the top.';

async function makeRoutineWithANote(page: Page, request: APIRequestContext, email: string) {
  const { apiUrl } = await (await request.get('/config.json')).json();
  const login = await request.post(`${apiUrl}/api/auth/login`, { data: { email, password: 'password123' } });
  const { token } = await login.json();
  const headers = { Authorization: `Bearer ${token}` };
  const me = await (await request.get(`${apiUrl}/api/auth/me`, { headers })).json();
  const personId = me.people[0].id;
  const catalogue = await (await request.get(`${apiUrl}/api/exercises`, { headers })).json();
  const pushUp = catalogue.find((e: { name: string }) => e.name === 'Push-up');
  expect(pushUp, 'the library has Push-up').toBeTruthy();
  const created = await request.post(`${apiUrl}/api/people/${personId}/routines`, {
    headers,
    data: {
      name: 'Zorp Cues',
      routineType: 'timed',
      exercises: [{ exerciseId: pushUp.id, stepMode: 'until_done', note: NOTE }],
    },
  });
  expect(created.status(), await created.text()).toBe(200);
  return (await created.json()).id as number;
}

async function openPage(page: Page, routineId: number) {
  await page.goto(`/app/routines/${routineId}`);
  await expect(page.getByRole('heading', { name: 'Zorp Cues', level: 1 })).toBeVisible();
}

for (const [label, size, underName] of [
  ['a phone at 320px', { width: 320, height: 640 }, false],
  ['an iPad', { width: 820, height: 1180 }, true],
] as const) {
  test(`a step note sits under its step on ${label}, line breaks kept`, async ({ page, request }) => {
    await page.setViewportSize(size);
    const email = await registerHousehold(page, request, 'Isla');
    const routineId = await makeRoutineWithANote(page, request, email);
    await openPage(page, routineId);

    const row = page.locator('.routine-page-step-row').first();
    const name = row.locator('.routine-page-step-name');
    const note = page.locator('.routine-page-step-note').first();
    await expect(row).toContainText('Until done');
    await expect(note).toHaveText(NOTE);

    const pictureBox = (await row.locator('.exercise-thumb').boundingBox())!;
    const rowBox = (await row.boundingBox())!;
    const nameBox = (await name.boundingBox())!;
    const noteBox = (await note.boundingBox())!;
    // Below the whole row (picture, name and "Until done"), never beside the time.
    expect(noteBox.y).toBeGreaterThanOrEqual(rowBox.y + rowBox.height - 1);
    // Two lines: its own line break kept.
    const lineHeight = await note.evaluate((el) => {
      const style = getComputedStyle(el);
      return parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
    });
    expect(noteBox.height).toBeGreaterThan(lineHeight * 1.5);
    // Where the note's TEXT starts: on wider screens its left padding moves the text past the
    // picture to the name.
    const textLeft = await note.evaluate(
      (el) => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft),
    );
    expect(Math.abs(textLeft - (underName ? nameBox.x : pictureBox.x))).toBeLessThanOrEqual(2);
  });
}
