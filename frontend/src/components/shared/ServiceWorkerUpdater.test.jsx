import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ServiceWorkerUpdater from './ServiceWorkerUpdater';
import { __resetSwUpdateForTests, markUpdateAvailable } from '../../lib/swUpdate';

describe('ServiceWorkerUpdater', () => {
  afterEach(() => {
    __resetSwUpdateForTests();
    vi.restoreAllMocks();
  });

  it('renders nothing until a new version is available', () => {
    render(<ServiceWorkerUpdater />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('prompts once an update is marked available, and reloads via the stashed update function on Reload', () => {
    const updateSW = vi.fn();
    render(<ServiceWorkerUpdater />);

    act(() => markUpdateAvailable(updateSW));
    expect(screen.getByRole('dialog')).toHaveTextContent(/new version is available/i);

    fireEvent.click(screen.getByRole('button', { name: /reload/i }));
    expect(updateSW).toHaveBeenCalledWith(true);
  });

  // The page can take a few seconds to go (RELOAD_FALLBACK_MS), and a button that did nothing got tapped again.
  it('says Reloading and takes no second tap until the page goes', () => {
    const updateSW = vi.fn();
    render(<ServiceWorkerUpdater />);
    act(() => markUpdateAvailable(updateSW));
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    const button = screen.getByRole('button', { name: 'Reloading…' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(updateSW).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Later' })).toBeDisabled();
  });

  it('can be dismissed without reloading (never interrupts a workout)', () => {
    const updateSW = vi.fn();
    render(<ServiceWorkerUpdater />);

    act(() => markUpdateAvailable(updateSW));
    fireEvent.click(screen.getByRole('button', { name: /later/i }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(updateSW).not.toHaveBeenCalled();
  });

  // It covered Save on the cover photo's sheet. jsdom draws no :has(), so this holds the two halves the
  // rule needs: the class is on the message, and no inline display is there to beat the rule.
  it('leaves hiding it behind an open sheet to index.css', () => {
    render(<ServiceWorkerUpdater />);
    act(() => markUpdateAvailable(vi.fn()));
    const message = screen.getByRole('dialog');
    expect(message).toHaveClass('update-notice');
    expect(message.style.display).toBe('');
    const css = readFileSync('src/index.css', 'utf8');
    expect(css).toMatch(/body:has\(\[data-scroll-lock\]\) \.update-notice \{\s*display: none;/);
  });
});
