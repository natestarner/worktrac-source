import { describe, expect, it } from 'vitest';
import { shortPersonName } from './shortPersonName';

const people = (...names) => names.map((name, i) => ({ id: i + 1, name }));
const shorts = (...names) => {
  const all = people(...names);
  return all.map((p) => shortPersonName(p, all));
};

describe('shortPersonName', () => {
  it('is the first name when nobody shares it', () => {
    expect(shorts('Alex Carter', 'Jordan')).toEqual(['Alex', 'Jordan']);
  });

  it('adds the last initial for two people with one first name', () => {
    expect(shorts('Sam Carter', 'Sam Rivera', 'Jordan Lee')).toEqual(['Sam C.', 'Sam R.', 'Jordan']);
  });

  it('is the whole name when the initial is the same too, or there is no last name', () => {
    expect(shorts('Sam Carter', 'Sam Cole')).toEqual(['Sam Carter', 'Sam Cole']);
    expect(shorts('Sam', 'sam Rivera')).toEqual(['Sam', 'sam R.']);
  });

  it('has nothing to say without a person', () => {
    expect(shortPersonName(undefined, [])).toBeNull();
  });
});
