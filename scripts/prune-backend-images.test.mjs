// node --test scripts/prune-backend-images.test.mjs (package-retention.yml runs it before it deletes)
import assert from 'node:assert/strict';
import test from 'node:test';
import { plan } from './prune-backend-images.mjs';

// Release n is an index with two untagged parts, as docker/build-push-action pushes it. Higher is newer.
function release(n, tags = [`tag${n}`]) {
  const at = (second) => new Date(Date.UTC(2026, 0, n, 0, 0, second)).toISOString();
  return [
    { id: n * 10, digest: `index${n}`, tags, createdAt: at(2) },
    { id: n * 10 + 1, digest: `image${n}`, tags: [], createdAt: at(0) },
    { id: n * 10 + 2, digest: `record${n}`, tags: [], createdAt: at(1) },
  ];
}
const partsOf = async (digest) => {
  const n = digest.replace('index', '');
  return [`image${n}`, `record${n}`];
};
const tenReleases = [...Array(10).keys()].flatMap((i) => release(i + 1, i === 9 ? ['tag10', 'latest'] : undefined));
const digests = (versions) => versions.map((v) => v.digest).sort();

test('keeps the newest releases whole, and counts releases, not stored versions', async () => {
  const { remove } = await plan({ versions: tenReleases, inUse: ['tag10'], keep: 7, partsOf });
  assert.deepEqual(digests(remove), digests([...release(1), ...release(2), ...release(3)]));
});

test('an image in use stays whole however old it is', async () => {
  const { remove } = await plan({ versions: tenReleases, inUse: ['tag10', 'tag2'], keep: 3, partsOf });
  const gone = digests(remove);
  for (const v of release(2)) assert.ok(!gone.includes(v.digest), `${v.digest} must stay`);
  assert.ok(gone.includes('index1') && gone.includes('index5'));
});

test('deletes nothing when an image in use is not in the registry', async () => {
  await assert.rejects(plan({ versions: tenReleases, inUse: ['tag99'], keep: 3, partsOf }), /tag99/);
});

test('deletes nothing when no image in use is named, or an image cannot be read', async () => {
  await assert.rejects(plan({ versions: tenReleases, inUse: [], keep: 3, partsOf }));
  const unreadable = async () => { throw new Error('registry down'); };
  await assert.rejects(plan({ versions: tenReleases, inUse: ['tag10'], keep: 3, partsOf: unreadable }));
});

test('leaves the untagged parts of a push still under way', async () => {
  const pushing = { id: 999, digest: 'image11', tags: [], createdAt: '2026-01-11T00:00:00.000Z' };
  const { remove } = await plan({ versions: [...tenReleases, pushing], inUse: ['tag10'], keep: 3, partsOf });
  assert.ok(!digests(remove).includes('image11'));
});
