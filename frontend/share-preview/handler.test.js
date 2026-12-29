import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createHandler } from './handler';

// The page a shared link answers with, for the apps that draw a preview from it.
const html = readFileSync('index.html', 'utf8').replaceAll('__APP_ORIGIN__', 'https://app.dev.huddle.fitness');
const site = {
  html,
  apiUrl: 'https://api.dev.huddle.fitness',
  appOrigin: 'https://app.dev.huddle.fitness',
  headers: { 'X-Frame-Options': 'DENY' },
};
const LINK = 'https://app.dev.huddle.fitness/r/AbCdE12345';

const timed = (overrides = {}) => ({
  code: 'AbCdE12345',
  name: 'Morning Burn',
  routineType: 'timed',
  rounds: 3,
  sharedBy: 'Pat S.',
  creator: null,
  exercises: [
    { exerciseName: 'Push-Up', trackingType: 'reps', section: 'main', stepMode: 'countdown', durationSeconds: 60, imageKey: 'push-up' },
    { exerciseName: 'Plank', trackingType: 'duration', section: 'main', stepMode: 'countdown', durationSeconds: 60, imageKey: 'plank' },
  ],
  ...overrides,
});

const answering = (body, status = 200) =>
  vi.fn(async () => ({ ok: status === 200, status, json: async () => body }));

function meta(page, name) {
  const doc = new DOMParser().parseFromString(page, 'text/html');
  return doc.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute('content');
}

describe('a shared link', () => {
  it("answers with the app's page, titled and pictured as the routine", async () => {
    const fetch = answering(timed());
    const { status, headers, body } = await createHandler(site, { fetch })(LINK);

    expect(fetch.mock.calls[0][0]).toBe('https://api.dev.huddle.fitness/api/shared/AbCdE12345/preview');
    expect(status).toBe(200);
    // Azure adds the site's security headers to files only, so they have to be here.
    expect(headers).toMatchObject({ 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-cache' });
    expect(meta(body, 'og:title')).toBe('Morning Burn');
    expect(meta(body, 'og:description')).toBe('About 6 min · Timed · 2 exercises · 3 rounds · Shared by Pat S.');
    expect(meta(body, 'og:url')).toBe(LINK);
    expect(meta(body, 'og:image')).toMatch(/^https:\/\/api\.dev\.huddle\.fitness\/api\/shared\/AbCdE12345\/preview\.jpg\?exercises=2&min=6&rounds=3&v=\w+$/);
    expect(meta(body, 'twitter:card')).toBe('summary_large_image');
    expect(body).toContain('<title>Morning Burn · Huddle</title>');
    // Still the app: a person's browser gets this page too.
    expect(body).toContain('<div id="root"></div>');
    expect(body).toContain('/src/main.jsx');
  });

  it("says a creator's routine is by them", async () => {
    const shared = timed({ sharedBy: 'Huddle', creator: { key: 'huddle', name: 'Huddle' }, routineType: 'standard' });
    const { body } = await createHandler(site, { fetch: answering(shared) })(LINK);
    expect(meta(body, 'og:description')).toBe('2 exercises · Self-paced · By Huddle');
    // A standard routine has no length to print, and its rounds aren't played.
    expect(meta(body, 'og:image')).toMatch(/preview\.jpg\?exercises=2&v=\w+$/);
  });

  it('answers a program the same way, from its own address', async () => {
    const routine = timed({ rounds: 10 });
    const program = {
      code: 'AbCdE12345',
      name: 'Strong at Home',
      timesAround: 3,
      sharedBy: 'Huddle',
      creator: { key: 'huddle', name: 'Huddle' },
      workouts: [{ week: 1, routine: 0 }, { week: 2, routine: 0 }],
      routines: [routine],
    };
    const fetch = answering(program);
    const { body } = await createHandler(site, { fetch })('https://app.dev.huddle.fitness/p/AbCdE12345');
    expect(fetch.mock.calls[0][0]).toBe('https://api.dev.huddle.fitness/api/shared-programs/AbCdE12345/preview');
    expect(meta(body, 'og:title')).toBe('Strong at Home');
    expect(meta(body, 'og:description')).toBe('6 weeks · 1 workout a week · About 20 min · By Huddle');
    expect(meta(body, 'og:url')).toBe('https://app.dev.huddle.fitness/p/AbCdE12345');
    expect(meta(body, 'og:image')).toMatch(/^https:\/\/api\.dev\.huddle\.fitness\/api\/shared-programs\/AbCdE12345\/preview\.jpg\?v=\w+$/);
  });

  it('keeps a hostile name inside its tag', async () => {
    const name = `"><script>alert(1)</script> $& 'x'`;
    const { body } = await createHandler(site, { fetch: answering(timed({ name })) })(LINK);
    expect(meta(body, 'og:title')).toBe(name);
    expect(body).not.toContain('<script>alert');
  });

  it('gives new pictures a new address', async () => {
    const picture = async (shared) => meta((await createHandler(site, { fetch: answering(shared) })(LINK)).body, 'og:image');
    const before = await picture(timed());
    const after = await picture(timed({ exercises: [...timed().exercises].reverse() }));
    expect(after).not.toBe(before);
    expect(await picture(timed({ name: 'Renamed' }))).toBe(before);
  });

  it('is the plain page when the link is off, busy or unreachable, and never an error', async () => {
    const dead = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    for (const fetch of [answering({}, 404), answering({}, 429), answering({}, 503), dead]) {
      expect(await createHandler(site, { fetch })(LINK)).toMatchObject({ status: 200, body: html });
    }
  });

  it("asks the API nothing for a path that isn't a link", async () => {
    const fetch = answering(timed());
    for (const path of ['/r/', '/r/short', '/r/AbCdE12345/more', '/q/AbCdE12345', '/p/short', '/r/%E0', 'http://[', undefined]) {
      expect((await createHandler(site, { fetch })(path)).body).toBe(html);
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});
