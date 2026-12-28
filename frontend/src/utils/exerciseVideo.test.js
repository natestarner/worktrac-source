import { describe, expect, it } from 'vitest';
import { carriesOwnVideo, embedSrc, exerciseVideo, shortLink, watchUrl } from './exerciseVideo';

const row = (video) => ({ id: 1, name: 'Barbell Bench Press', video });
const VIDEO = { provider: 'youtube', videoId: 'j7ULT6dznNc', startSeconds: 12, sourceLabel: 'Muscle & Strength' };

describe('exerciseVideo', () => {
  it('reads a YouTube video off the catalog row', () => {
    expect(exerciseVideo(row(VIDEO))).toEqual({
      videoId: 'j7ULT6dznNc',
      startSeconds: 12,
      sourceLabel: 'Muscle & Strength',
      tall: false,
      shared: false,
    });
    expect(exerciseVideo(row({ ...VIDEO, tall: true, shared: true }))).toMatchObject({ tall: true, shared: true });
  });

  // A catalog cached before videos existed, a custom exercise, a temp row created offline.
  it('answers null for a row with no video', () => {
    expect(exerciseVideo(row(null))).toBeNull();
    expect(exerciseVideo(row(undefined))).toBeNull();
    expect(exerciseVideo({ id: 'temp-exercise-1', name: 'X' })).toBeNull();
    expect(exerciseVideo(undefined)).toBeNull();
  });

  it('treats anything that is not a YouTube id as no video', () => {
    expect(exerciseVideo(row({ ...VIDEO, provider: 'vimeo' }))).toBeNull();
    expect(exerciseVideo(row({ ...VIDEO, videoId: 'https://evil.example/' }))).toBeNull();
    expect(exerciseVideo(row({ ...VIDEO, videoId: 'short' }))).toBeNull();
    expect(exerciseVideo(row({ ...VIDEO, videoId: undefined }))).toBeNull();
  });

  it('drops a start that is not a positive whole second, and names YouTube when no one is named', () => {
    expect(exerciseVideo(row({ ...VIDEO, startSeconds: 0 })).startSeconds).toBeNull();
    expect(exerciseVideo(row({ ...VIDEO, startSeconds: -4 })).startSeconds).toBeNull();
    expect(exerciseVideo(row({ ...VIDEO, startSeconds: 1.5 })).startSeconds).toBeNull();
    expect(exerciseVideo(row({ ...VIDEO, sourceLabel: ' ' })).sourceLabel).toBe('YouTube');
  });
});

describe('embedSrc', () => {
  // On the web the embed page is on this origin; config.js#getEmbedOrigin answers '' until a
  // config.json names another (the App Store app's does).
  it('is this app’s own embed page, muted, starting where the demonstration starts', () => {
    expect(embedSrc(exerciseVideo(row(VIDEO)))).toBe('/embed/youtube.html?v=j7ULT6dznNc&start=12&mute=1');
  });

  it('leaves the start off when there is none', () => {
    expect(embedSrc(exerciseVideo(row({ ...VIDEO, startSeconds: null })))).toBe('/embed/youtube.html?v=j7ULT6dznNc&mute=1');
  });
});

describe('watchUrl', () => {
  it('is the video on YouTube, at the same start', () => {
    expect(watchUrl(exerciseVideo(row(VIDEO)))).toBe('https://www.youtube.com/watch?v=j7ULT6dznNc&t=12s');
  });
});

describe('shortLink', () => {
  it('is the video as somebody would paste it, starting where it starts', () => {
    expect(shortLink(exerciseVideo(row(VIDEO)))).toBe('youtu.be/j7ULT6dznNc?t=12');
    expect(shortLink(exerciseVideo(row({ ...VIDEO, startSeconds: null })))).toBe('youtu.be/j7ULT6dznNc');
  });
});

describe('carriesOwnVideo', () => {
  const catalog = [
    { id: 1, isGlobal: true, video: VIDEO },
    { id: 2, isGlobal: false, video: VIDEO },
    { id: 3, isGlobal: false, video: null, videoUnavailable: true },
  ];
  it('is for the household’s own videos, in a step or one of its alternatives', () => {
    expect(carriesOwnVideo([{ exerciseId: 2 }], catalog)).toBe(true);
    expect(carriesOwnVideo([{ exerciseId: 1, alternatives: [{ exerciseId: 2 }] }], catalog)).toBe(true);
    expect(carriesOwnVideo([{ exerciseId: 1 }, { exerciseId: 3 }], catalog)).toBe(false);
    expect(carriesOwnVideo(undefined, undefined)).toBe(false);
  });
});
