import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PERSON_COLOR_GROUPS, colorByKey, nextPersonColor, personColor } from './personColors';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const COLORS = PERSON_COLOR_GROUPS.flat();

// WCAG contrast of two hex colors.
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('the person colors', () => {
  it('are the same keys the server accepts, picked for a new person in the same order', () => {
    const java = readFileSync(
      resolve(REPO, 'backend/src/main/java/com/worktrac/backend/person/PersonColor.java'),
      'utf8',
    );
    const serverKeys = java.match(/enum PersonColor \{([\s\S]*?);/)[1].split(',').map((k) => k.trim().toLowerCase());
    expect(serverKeys).toHaveLength(18);
    // Adding person after person hands out every key once, in the server's order.
    const people = [];
    for (let i = 0; i < 18; i += 1) people.push({ id: i, color: nextPersonColor(people) });
    expect(people.map((p) => p.color)).toEqual(serverKeys);
    expect(COLORS.map((c) => c.key).sort()).toEqual([...serverKeys].sort());
  });

  it.each(COLORS)('$name carries a white initial, and its ring shows in the player, light and dark', ({ hex }) => {
    const rgb = channels(hex);
    expect(contrast(rgb, [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
    // The check's ring in a two-per-row tile (index.css, .player--crowd): against the tile, and
    // against the check's own fill. In dark it is mixed with a fifth of white.
    const inDark = rgb.map((v) => v * 0.8 + 255 * 0.2);
    for (const under of ['#f1efea', '#ffffff']) expect(contrast(rgb, channels(under))).toBeGreaterThanOrEqual(3);
    for (const under of ['#2a2723', '#221f1c']) expect(contrast(inDark, channels(under))).toBeGreaterThanOrEqual(3);
  });
});

describe('personColor', () => {
  it('shows the saved color, wherever the person sits in the household', () => {
    expect(personColor({ color: 'plum' }, 0).key).toBe('plum');
    expect(personColor({ color: 'plum' }, 5).key).toBe('plum');
  });

  it('shows the color of their place for somebody with none saved, as before colors existed', () => {
    expect([0, 1, 7, 8].map((place) => personColor({ color: null }, place).key)).toEqual([
      'terracotta', 'blue', 'slate', 'terracotta',
    ]);
  });

  it("shows Slate for a key this build doesn't know", () => {
    expect(colorByKey('chartreuse').key).toBe('slate');
    expect(personColor({ color: 'chartreuse' }, 0).key).toBe('slate');
  });
});

describe('nextPersonColor', () => {
  it('fills the first gap rather than going by the number of people', () => {
    expect(nextPersonColor([{ color: 'blue' }, { color: 'violet' }])).toBe('terracotta');
  });

  it('counts the color somebody shows when they have none saved', () => {
    expect(nextPersonColor([{ color: null }])).toBe('blue');
  });

  it('goes to the least used once all 18 are taken', () => {
    const everyone = COLORS.map((c) => ({ color: c.key }));
    expect(nextPersonColor(everyone)).toBe('terracotta');
    expect(nextPersonColor([...everyone, { color: 'terracotta' }])).toBe('blue');
  });
});
