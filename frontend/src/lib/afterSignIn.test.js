import { beforeEach, describe, expect, it } from 'vitest';
import { rememberAfterSignIn, returningToSharedRoutine, takeAfterSignIn } from './afterSignIn';

// Where a signed-out person goes after /login: two exact shapes of our own routes, never anything a
// URL could forward (an open redirect).

beforeEach(() => sessionStorage.clear());

describe('afterSignIn', () => {
  it('brings an AI app consent request back, once', () => {
    rememberAfterSignIn('/connect?request=abc_123');
    expect(takeAfterSignIn()).toBe('/connect?request=abc_123');
    expect(takeAfterSignIn()).toBe('/app/log');
  });

  it('brings an invitation to follow a family routine back (phase 6)', () => {
    rememberAfterSignIn('/app/follow/AbC-12_x?person=42');
    expect(takeAfterSignIn()).toBe('/app/follow/AbC-12_x?person=42');
    rememberAfterSignIn('/app/follow/AbC-12_x');
    expect(takeAfterSignIn()).toBe('/app/follow/AbC-12_x');
  });

  // A shared routine's link (Duet loop 2): kept through sign-in and sign-up, and a new account's
  // welcome waits while it is on the way (returningToSharedRoutine peeks without taking it).
  it('brings a shared routine link back, once', () => {
    rememberAfterSignIn('/r/AbCdE12345');
    expect(returningToSharedRoutine()).toBe(true);
    expect(returningToSharedRoutine()).toBe(true);
    expect(takeAfterSignIn()).toBe('/r/AbCdE12345');
    expect(returningToSharedRoutine()).toBe(false);
    expect(takeAfterSignIn()).toBe('/app/log');
  });

  it('is not on the way to a shared routine for any other return path', () => {
    rememberAfterSignIn('/connect?request=abc_123');
    expect(returningToSharedRoutine()).toBe(false);
  });

  it.each([
    'https://evil.example/app/follow/x',
    '//evil.example',
    '/app/history',
    '/app/follow/x/../../billing',
    '/app/follow/x?person=1&next=//evil',
    '/app/follow/x?person=abc',
    `/app/follow/${'x'.repeat(65)}`,
    '/connect?request=a b',
    '/r/short',
    '/r/AbCdE12345/x',
    '/r/AbCdE1234!',
    '/r/AbCdE12345?next=//evil',
  ])('refuses %s, written or read', (path) => {
    rememberAfterSignIn(path);
    expect(takeAfterSignIn()).toBe('/app/log');
    sessionStorage.setItem('huddle-after-sign-in', path);
    expect(takeAfterSignIn()).toBe('/app/log');
  });
});
