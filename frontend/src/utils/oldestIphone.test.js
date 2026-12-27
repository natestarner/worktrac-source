import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

// The iPhone app supports iOS 15.0 (IPHONEOS_DEPLOYMENT_TARGET), and the build doesn't fill in what a phone
// lacks, so one of these throws there and nowhere we test. Five `.at(-1)` had got in by 2026-12-27. Not a
// lint rule: the linter can't tell `list.at(-1)` from a field named `at`.
const TOO_NEW = /\.(at|findLast|findLastIndex|toSorted|toReversed|toSpliced)\(|\b(structuredClone|Object\.hasOwn|Object\.groupBy)\(/;

const SRC = join(process.cwd(), 'src');

it('the app calls nothing the oldest iPhone it supports lacks', () => {
  const found = readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.jsx?$/.test(f.name) && !/\.(test|bench)\.jsx?$/.test(f.name))
    .map((f) => join(f.parentPath, f.name))
    .filter((f) => !f.startsWith(join(SRC, 'test')))
    .flatMap((f) =>
      readFileSync(f, 'utf8')
        .split('\n')
        .map((line, i) => `${relative(SRC, f)}:${i + 1} ${line.trim()}`)
        .filter((line) => TOO_NEW.test(line)),
    );
  expect(found).toEqual([]);
});
