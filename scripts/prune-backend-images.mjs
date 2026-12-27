// Deletes old worktrac-backend images from GHCR, and never one that an environment runs or would roll back
// to. Run by .github/workflows/package-retention.yml, which says why there is a limit at all.
//
//   GH_TOKEN  a PAT with read:packages and delete:packages (the workflow says why GITHUB_TOKEN can't)
//   OWNER     the account that owns the packages and the deploy repo
//   KEEP      how many of the newest releases to keep (default 30)
//   DRY_RUN   "false" deletes; anything else only prints
//
// ⚠️ An image is often several stored versions: the tagged index, plus untagged ones for the platform and its
// build record, which the index names by digest. Deleting one of those breaks the image, and counting them as
// releases is how "the newest 30" came to cover about ten.

import { pathToFileURL } from 'node:url';

const PACKAGE = 'worktrac-backend';
const DEPLOY_REPO = 'worktrac-deploy';
const TAG_FILE = 'manifests/image-tag.txt';
const TAG = /^[0-9a-f]{7,40}$/;

/**
 * What to delete. Throws, deleting nothing, when an image that must stay can't be found: that means this
 * script no longer understands how images are tagged.
 *
 * @param versions  newest first or not: [{ id, digest, tags, createdAt }]
 * @param inUse     tags that must stay whatever their age
 * @param keep      how many of the newest tagged images to keep besides
 * @param partsOf   (digest) => the digests an image is made of
 */
export async function plan({ versions, inUse, keep, partsOf }) {
  if (inUse.length === 0) throw new Error('No image in use was named, so nothing is safe to delete.');
  const newestFirst = [...versions].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const tagged = newestFirst.filter((v) => v.tags.length > 0);
  const kept = new Map(tagged.slice(0, keep).map((v) => [v.digest, v]));
  for (const tag of [...inUse, 'latest']) {
    const version = tagged.find((v) => v.tags.includes(tag));
    if (!version) throw new Error(`Image ${tag} has to stay, but the registry has no such tag.`);
    kept.set(version.digest, version);
  }
  const parts = new Set();
  for (const digest of kept.keys()) {
    for (const part of await partsOf(digest)) parts.add(part);
  }
  // An untagged version newer than the oldest kept image may belong to a push still under way.
  const oldestKept = [...kept.values()].map((v) => v.createdAt).sort()[0];
  const remove = newestFirst.filter((v) => !kept.has(v.digest) && !parts.has(v.digest)
    && (v.tags.length > 0 || v.createdAt < oldestKept));
  return { kept: [...kept.values()], remove };
}

async function request(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${options.method ?? 'GET'} ${url} answered ${response.status}`);
  return response;
}

function github(token) {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  return (path, options = {}) => request(`https://api.github.com${path}`, { ...options, headers });
}

async function allVersions(api, owner) {
  const out = [];
  for (let page = 1; ; page += 1) {
    const rows = await (await api(`/users/${owner}/packages/container/${PACKAGE}/versions?per_page=100&page=${page}`)).json();
    out.push(...rows.map((v) => ({
      id: v.id, digest: v.name, tags: v.metadata?.container?.tags ?? [], createdAt: v.created_at,
    })));
    if (rows.length < 100) return out;
  }
}

/** The tag an environment runs, and with `previous` the different one it ran before: its way back. */
async function deployedTags(api, owner, branch, previous) {
  const repo = `/repos/${owner}/${DEPLOY_REPO}`;
  const at = async (ref) => {
    const file = await (await api(`${repo}/contents/${TAG_FILE}?ref=${ref}`)).json();
    const tag = Buffer.from(file.content, 'base64').toString('utf8').trim();
    if (!TAG.test(tag)) throw new Error(`${TAG_FILE} on ${ref} doesn't hold an image tag.`);
    return tag;
  };
  const tags = [await at(branch)];
  if (previous) {
    // First parents only: a promotion brings in every tag lower ran, and production ran none of those.
    let commit = await (await api(`${repo}/commits/${branch}`)).json();
    for (let step = 0; step < 50 && commit.parents.length > 0 && tags.length < 2; step += 1) {
      commit = await (await api(`${repo}/commits/${commit.parents[0].sha}`)).json();
      const tag = await at(commit.sha);
      if (tag !== tags[0]) tags.push(tag);
    }
    if (tags.length < 2) throw new Error(`Couldn't find what ${branch} ran before ${tags[0]}.`);
  }
  return tags;
}

function partsReader(owner, token) {
  const headers = {
    Authorization: `Bearer ${Buffer.from(token).toString('base64')}`,
    Accept: ['application/vnd.oci.image.index.v1+json', 'application/vnd.docker.distribution.manifest.list.v2+json',
      'application/vnd.oci.image.manifest.v1+json', 'application/vnd.docker.distribution.manifest.v2+json'].join(', '),
  };
  return async (digest) => {
    const manifest = await (await request(`https://ghcr.io/v2/${owner}/${PACKAGE}/manifests/${digest}`, { headers })).json();
    return (manifest.manifests ?? []).map((m) => m.digest);
  };
}

async function main() {
  const { GH_TOKEN: token, OWNER: owner } = process.env;
  const keep = Number(process.env.KEEP ?? 30);
  if (!token || !owner || !Number.isInteger(keep) || keep < 1) throw new Error('GH_TOKEN, OWNER and KEEP are needed.');
  const dryRun = process.env.DRY_RUN !== 'false';
  const api = github(token);

  const production = await deployedTags(api, owner, 'production', true);
  const lower = await deployedTags(api, owner, 'lower', false);
  console.log(`Production runs ${production[0]} and ran ${production[1]} before it. Lower runs ${lower[0]}.`);

  const versions = await allVersions(api, owner);
  const { kept, remove } = await plan({
    versions, inUse: [...production, ...lower], keep, partsOf: partsReader(owner, token),
  });
  console.log(`${versions.length} stored versions: keeping ${kept.length} images and their parts, `
    + `${dryRun ? 'would delete' : 'deleting'} ${remove.length} versions.`);
  for (const version of remove) {
    console.log(`  ${version.createdAt} ${version.tags.join(',') || '(untagged)'} ${version.digest}`);
    if (!dryRun) {
      await api(`/users/${owner}/packages/container/${PACKAGE}/versions/${version.id}`, { method: 'DELETE' });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
