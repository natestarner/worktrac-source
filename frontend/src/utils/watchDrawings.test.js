import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const app = join(import.meta.dirname, '../../');
const keysIn = (folder) => readdirSync(join(app, folder)).map((f) => f.replace(/\.\w+$/, '')).sort();
const PUBLIC = 'public/exercise-images';
const WATCH = 'ios/App/HuddleWatch/exercise-images';

// watchOS can't open WebP, so the Watch app has its own PNG of each drawing (Nate saw the dumbbell for every
// exercise in 2.4 and in the first 2.5 builds). Failing? Run `python scripts/watch-exercise-images.py`.
it('gives the Watch a PNG of every drawing, made from the one the app has now', () => {
  expect(keysIn(WATCH)).toEqual(keysIn(PUBLIC));
  const stale = keysIn(WATCH).filter((key) => {
    const png = readFileSync(join(app, WATCH, `${key}.png`));
    const source = createHash('sha256').update(readFileSync(join(app, `${PUBLIC}-512`, `${key}.webp`))).digest('hex').slice(0, 16);
    return png.toString('latin1', 1, 4) !== 'PNG' || !png.includes(`Source\0${source}`);
  });
  expect(stale).toEqual([]);
});
