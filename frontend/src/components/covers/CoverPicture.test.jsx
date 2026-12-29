import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CoverPicture, { ASK_AGAIN_MS } from './CoverPicture';

// Nate, 2026-12-29: "one of the images won't load fully". Its download had stopped partway without failing.
describe('CoverPicture', () => {
  const cover = { small: 'https://p.test/a-600.jpg', large: 'https://p.test/a.jpg', width: 2000, height: 1125, framings: {} };
  const images = () => [...document.querySelectorAll('img')];
  const addresses = () => images().map((img) => img.getAttribute('src'));
  const open = () => render(<CoverPicture cover={cover} fallback={<p>drawings</p>} />);
  const wait = (ms) => act(() => vi.advanceTimersByTime(ms));

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('never shows part of a photo', () => {
    open();
    expect(images()[0]).toHaveClass('is-coming');
    fireEvent.load(images()[0]);
    expect(images()[0]).not.toHaveClass('is-coming');
    wait(ASK_AGAIN_MS * 2);
    expect(addresses()).toEqual([cover.large]);
  });

  it('asks once more for one that is stuck, keeping the first, and shows whichever is whole', () => {
    open();
    wait(ASK_AGAIN_MS);
    expect(addresses()).toEqual([cover.large, `${cover.large}?again`]);
    fireEvent.load(images()[1]);
    expect(addresses()).toEqual([`${cover.large}?again`]);
    expect(images()[0]).not.toHaveClass('is-coming');
  });

  it('lets a photo that is only slow finish', () => {
    open();
    wait(ASK_AGAIN_MS);
    fireEvent.load(images()[0]);
    expect(addresses()).toEqual([cover.large]);
  });

  it('asks again at once for one that failed, and draws the stand-in only when both have', () => {
    open();
    fireEvent.error(images()[0]);
    expect(addresses()).toEqual([`${cover.large}?again`]);
    expect(screen.queryByText('drawings')).toBeNull();
    fireEvent.error(images()[0]);
    expect(images()).toEqual([]);
    expect(screen.getByText('drawings')).toBeInTheDocument();
  });

  it('starts afresh for another photo', () => {
    const { rerender } = open();
    fireEvent.error(images()[0]);
    fireEvent.error(images()[0]);
    rerender(<CoverPicture cover={{ ...cover, large: 'https://p.test/b.jpg' }} fallback={<p>drawings</p>} />);
    expect(addresses()).toEqual(['https://p.test/b.jpg']);
  });
});
