import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// Words Nate has settled (docs/brand/standard.md, "Decided"), on every screen but the admin portal: the code
// says `session` everywhere, so the word finds its way back. This reads the text between tags and in the props a
// person sees or hears, up to a value put into it; a sentence built in JavaScript is not looked at.
const NOT = [
  [/\bsessions?\b/i, 'workout'],
  [/\blog in\b|\blogin (page|screen)\b/i, 'sign in'],
  [/\baccount holders?\b/i, 'account owner'], // the website and the legal pages say holder, the app one word
  [/\blog out\b|\blogged out\b/i, 'sign out'],
];

const screens = ['src/components', 'src/routes'].flatMap((root) =>
  readdirSync(root, { recursive: true })
    .filter((file) => file.endsWith('.jsx') && !file.includes('.test.') && !file.startsWith('admin'))
    .map((file) => join(root, file)),
);

// The import file's own column names, which people's files already have, and a trainer's appointments.
const MEANT = /^Session (Start|End|Type|Note)$|\bcover sessions\b/;

const shown = (source) => {
  const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  const between = [...code.matchAll(/>([^<>{}();=]+)[<{]/g)];
  const props = [...code.matchAll(/\b(?:label|title|aria-label|placeholder|alt|hint)="([^"]+)"/g)];
  return [...between, ...props].map((match) => match[1].replace(/\s+/g, ' ').trim()).filter((text) => !MEANT.test(text));
};

it('says workout, sign in and sign out, never session, log in or log out, and account owner', () => {
  expect(screens.length).toBeGreaterThan(100);
  const wrong = screens.flatMap((file) =>
    shown(readFileSync(file, 'utf8')).flatMap((text) =>
      NOT.filter(([word]) => word.test(text)).map(([, say]) => `${file}: "${text}" (say ${say})`),
    ),
  );
  expect(wrong).toEqual([]);
});
