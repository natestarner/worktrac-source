import { beforeEach, describe, expect, it } from 'vitest';
import { rememberAfterSignIn, takeAfterSignIn } from './afterSignIn';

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

  it.each([
    'https://evil.example/app/follow/x',
    '//evil.example',
    '/app/history',
    '/app/follow/x/../../billing',
    '/app/follow/x?person=1&next=//evil',
    '/app/follow/x?person=abc',
    `/app/follow/${'x'.repeat(65)}`,
    '/connect?request=a b',
  ])('refuses %s, written or read', (path) => {
    rememberAfterSignIn(path);
    expect(takeAfterSignIn()).toBe('/app/log');
    sessionStorage.setItem('huddle-after-sign-in', path);
    expect(takeAfterSignIn()).toBe('/app/log');
  });
});
