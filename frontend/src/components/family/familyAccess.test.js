import { describe, expect, it } from 'vitest';
import { showsFamily } from './familyAccess';

const two = [{ id: 1 }, { id: 2 }];

describe('showsFamily', () => {
  it('is for a Free or Plus household of two or more', () => {
    expect(showsFamily({ plan: 'FREE' }, two)).toBe(true);
    expect(showsFamily({ plan: 'PLUS' }, two)).toBe(true);
  });

  it('is not for one person, or before anyone is known', () => {
    expect(showsFamily({ plan: 'PLUS' }, [{ id: 1 }])).toBe(false);
    expect(showsFamily({ plan: 'PLUS' }, undefined)).toBe(false);
  });

  it('is not for a trainer’s practice, or a tier this build has not heard of', () => {
    expect(showsFamily({ plan: 'PRO' }, two)).toBe(false);
    expect(showsFamily({ plan: 'SOMETHING_NEWER' }, two)).toBe(false);
  });

  it('is not for a sign-in that cannot see everyone', () => {
    expect(showsFamily({ plan: 'PLUS', membersSeeEveryone: false }, two)).toBe(false);
  });

  it('is for a sign-in saved before plans existed, which is a household', () => {
    expect(showsFamily({}, two)).toBe(true);
    expect(showsFamily(null, two)).toBe(true);
  });
});
