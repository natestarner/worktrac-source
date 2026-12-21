import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText } from './copyText';

// Copy wherever the page runs: the Clipboard API where there is one, else selecting the text and
// asking the browser to copy (plain http, where the API is missing).

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

afterEach(() => {
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else delete navigator.clipboard;
  delete document.execCommand;
});

function clipboard(writeText) {
  Object.defineProperty(navigator, 'clipboard', { value: writeText ? { writeText } : undefined, configurable: true });
}

describe('copyText', () => {
  it('uses the Clipboard API when there is one', async () => {
    const writeText = vi.fn(async () => {});
    clipboard(writeText);
    document.execCommand = vi.fn(() => true);
    expect(await copyText('http://x/r/AbCdE12345')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('http://x/r/AbCdE12345');
    expect(document.execCommand).not.toHaveBeenCalled();
  });

  it('copies by selecting when the Clipboard API is missing, and leaves nothing behind', async () => {
    clipboard(null);
    let selected = null;
    document.execCommand = vi.fn(() => {
      selected = document.querySelector('textarea')?.value ?? null;
      return true;
    });
    expect(await copyText('http://x/r/AbCdE12345')).toBe(true);
    expect(document.execCommand).toHaveBeenCalledWith('copy');
    expect(selected).toBe('http://x/r/AbCdE12345');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('falls back when the Clipboard API refuses', async () => {
    clipboard(vi.fn(async () => { throw new Error('NotAllowedError'); }));
    document.execCommand = vi.fn(() => true);
    expect(await copyText('a')).toBe(true);
    expect(document.execCommand).toHaveBeenCalled();
  });

  it('says it could not copy when neither way works', async () => {
    clipboard(null);
    document.execCommand = vi.fn(() => { throw new Error('nope'); });
    expect(await copyText('a')).toBe(false);
    document.execCommand = vi.fn(() => false);
    expect(await copyText('a')).toBe(false);
  });
});
