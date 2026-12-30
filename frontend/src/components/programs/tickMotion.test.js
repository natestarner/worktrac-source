import { describe, expect, it, vi } from 'vitest';
import { freshlyDone, tickOff } from './tickMotion';

const NOW = Date.parse('2026-12-29T20:00:00Z');
const done = (key, happenedAt) => ({ state: 'done', entry: { key, happenedAt } });

describe('the workout that ticks itself off on its program’s page', () => {
  it('is the latest one, and only for the hours after it', () => {
    const week = { slots: [done('a', '2026-12-29T09:00:00Z'), done('b', '2026-12-29T19:30:00Z'), { state: 'next' }] };
    expect(freshlyDone(week, NOW).entry.key).toBe('b');
    expect(freshlyDone({ slots: [done('c', '2026-12-28T07:00:00Z')] }, NOW)).toBeNull();
    expect(freshlyDone({ slots: [{ state: 'next' }] }, NOW)).toBeNull();
  });

  it('ticks once', () => {
    document.body.innerHTML = '<div class="routine-page"><div class="program-list"><i id="m"><svg></svg></i></div></div>';
    const play = { when: (_, step) => step(), move: vi.fn() };
    tickOff(play, document.getElementById('m'), 'once');
    expect(play.move).toHaveBeenCalled();
    expect(freshlyDone({ slots: [done('once', '2026-12-29T19:00:00Z')] }, NOW)).toBeNull();
  });
});
