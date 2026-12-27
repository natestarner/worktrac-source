import { describe, expect, it } from 'vitest';
import { pageNameFor } from './pageNames';

describe('pageNameFor', () => {
  it('names a counted page by its route, never its real path', () => {
    expect(pageNameFor('/app/log')).toBe('/app/log');
    expect(pageNameFor('/app/history/')).toBe('/app/history');
    // An id never leaves the device: every exercise is the same page.
    expect(pageNameFor('/app/log/exercise/123')).toBe('/app/log/exercise');
    expect(pageNameFor('/app/log/exercise/temp-exercise-abc')).toBe('/app/log/exercise');
    expect(pageNameFor('/app/trends/exercise/12')).toBe('/app/trends');
    expect(pageNameFor('/app/trends/routine/12')).toBe('/app/trends');
    expect(pageNameFor('/register')).toBe('/register');
  });

  it('counts nothing for the admin portal or an unknown path', () => {
    expect(pageNameFor('/admin')).toBeNull();
    expect(pageNameFor('/admin/errors')).toBeNull();
    expect(pageNameFor('/app')).toBeNull();
    expect(pageNameFor('/somewhere-else')).toBeNull();
    expect(pageNameFor(undefined)).toBeNull();
  });
});
