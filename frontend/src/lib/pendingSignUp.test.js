import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPendingSignUp, keepPendingSignUp, pendingSignUp } from './pendingSignUp';

describe('pendingSignUp', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('is there for as long as the code works, and gone after', () => {
    keepPendingSignUp({ email: 'alex@example.com', personName: 'Alex', color: 'teal' });
    vi.advanceTimersByTime(14 * 60 * 1000);
    expect(pendingSignUp()).toMatchObject({ email: 'alex@example.com', personName: 'Alex', color: 'teal' });
    vi.advanceTimersByTime(60 * 1000);
    expect(pendingSignUp()).toBeNull();
  });

  it('is gone once cleared, and reads as nothing when damaged', () => {
    keepPendingSignUp({ email: 'alex@example.com' });
    clearPendingSignUp();
    expect(pendingSignUp()).toBeNull();
    localStorage.setItem('huddle-pending-sign-up', '{');
    expect(pendingSignUp()).toBeNull();
  });
});
