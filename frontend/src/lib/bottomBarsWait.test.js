import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installBottomBarsWait } from './bottomBarsWait';

const waiting = () => document.documentElement.dataset.barsWait !== undefined;
const send = (type) => document.body.dispatchEvent(new Event(type, { bubbles: true }));

describe('bottomBarsWait', () => {
  let bar;
  let uninstall;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div class="session-bar"></div>';
    bar = document.querySelector('.session-bar');
    uninstall = installBottomBarsWait();
  });

  afterEach(() => {
    uninstall();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('holds hidden bars back until the click that ends typing has been handled', () => {
    bar.style.display = 'none';
    send('pointerdown');
    expect(waiting()).toBe(true);
    send('pointerup');
    send('click');
    expect(waiting()).toBe(true);
    vi.advanceTimersByTime(0);
    expect(waiting()).toBe(false);
  });

  it('lets them back when a press ends without a click', () => {
    bar.style.display = 'none';
    send('pointerdown');
    send('pointercancel');
    vi.advanceTimersByTime(400);
    expect(waiting()).toBe(false);
  });

  it('leaves bars that are showing alone', () => {
    send('pointerdown');
    expect(waiting()).toBe(false);
  });
});
