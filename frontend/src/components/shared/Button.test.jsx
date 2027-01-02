import { fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Button from './Button';

// Button's pending state should always be visible for a minimum stretch, even when the
// wrapped action resolves almost instantly -- otherwise a fast (e.g. already-cached) action
// flashes the spinner for a handful of milliseconds, which reads as "did that even happen"
// almost as much as no feedback at all.
describe('Button minimum pending duration', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the spinner visible for at least the floor duration even if the action resolves instantly', async () => {
    const onClick = vi.fn(() => Promise.resolve());
    render(<Button onClick={onClick}>Save</Button>);

    const button = screen.getByRole('button', { name: 'Save' });
    await act(async () => {
      fireEvent.click(button);
      // Let the already-resolved promise's microtask actually settle.
      await Promise.resolve();
    });

    expect(button).toHaveAttribute('aria-disabled', 'true');

    await act(async () => {
      vi.advanceTimersByTime(399);
    });
    expect(button).toHaveAttribute('aria-disabled', 'true');

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(button).not.toHaveAttribute('aria-disabled');
  });

  it('does not hold the button pending any longer than the action itself takes once past the floor', async () => {
    let resolveClick;
    const onClick = vi.fn(() => new Promise((resolve) => { resolveClick = resolve; }));
    render(<Button onClick={onClick}>Save</Button>);

    const button = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-disabled', 'true');

    // Well past the floor -- the button should still be waiting on the real action.
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(button).toHaveAttribute('aria-disabled', 'true');

    await act(async () => {
      resolveClick();
      await Promise.resolve();
    });
    expect(button).not.toHaveAttribute('aria-disabled');
  });

  // The floor timer deliberately outlives the click that scheduled it, so it can also outlive the
  // COMPONENT: tap a button whose action resolves quickly, navigate away inside the remaining
  // ~400ms, and it fires into a tree that is gone. React makes that a harmless no-op, which is why
  // it went unnoticed -- but a timer that survives the whole ENVIRONMENT being torn down is not
  // harmless: React's scheduler reaches for `window` and throws `ReferenceError: window is not
  // defined`. That is an unhandled error, not a failed assertion, so it presented as frontend-ci
  // exiting 1 with all 978 tests passing, blamed on whichever test file was running at the time.
  //
  // Asserted as "no timer outlives the component" rather than by spying on clearTimeout, so the
  // test pins the property rather than the implementation that currently provides it.
  it('leaves no timer running after unmount', async () => {
    const onClick = vi.fn(() => Promise.resolve());
    const { unmount } = render(<Button onClick={onClick}>Save</Button>);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await Promise.resolve();
    });

    // The action resolved instantly, so the floor timer is now pending -- this is the window in
    // which navigating away used to strand it.
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

// While saving, the button must stay FOCUSED and keep its NAME. Natively disabling it dropped the
// focus to <body>, outside the open dialog, so Escape stopped closing Copy to... (1.5 test pass);
// hiding its label with `visibility: hidden` left screen readers a button with no name.
describe('Button while pending', () => {
  it('keeps the keyboard focus and its accessible name, and ignores further clicks', async () => {
    let resolveClick;
    const onClick = vi.fn(() => new Promise((resolve) => { resolveClick = resolve; }));
    render(<Button onClick={onClick}>Copy</Button>);

    const button = screen.getByRole('button', { name: 'Copy' });
    button.focus();
    fireEvent.click(button);

    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(document.activeElement).toBe(button);
    expect(screen.getByRole('button', { name: 'Copy' })).toBe(button);

    fireEvent.click(button);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveClick();
      await Promise.resolve();
    });
  });

  it('ignores a second click that lands before the pending re-render', () => {
    const onClick = vi.fn(() => new Promise(() => {}));
    render(<Button onClick={onClick}>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    act(() => {
      button.click();
      button.click();
    });
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

// Save in the program builder, working on after a question of its own (2.7's review, N3).
it('shows it is busy with something its own click no longer waits for', () => {
  const onClick = vi.fn();
  const { rerender } = render(<Button onClick={onClick} busy>Save</Button>);
  const button = screen.getByRole('button', { name: 'Save' });
  expect(button).toHaveAttribute('aria-busy', 'true');
  act(() => button.click());
  expect(onClick).not.toHaveBeenCalled();
  rerender(<Button onClick={onClick}>Save</Button>);
  act(() => button.click());
  expect(onClick).toHaveBeenCalledTimes(1);
});

// An explicit `visibility: visible` on the label overrides a hidden ancestor: "End workout" showed
// over the page while the SessionBar around it was hidden (2026-11-27). The label may only ever say
// `hidden`, and otherwise inherits.
describe('Button label visibility', () => {
  it('inherits its visibility unless pending, so a hidden parent hides it', () => {
    render(
      <div style={{ visibility: 'hidden' }}>
        <Button>End workout</Button>
      </div>,
    );
    expect(screen.getByText('End workout').style.visibility).toBe('');
  });
});
