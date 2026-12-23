import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHandler } from './handler';

// The function Azure runs. site.json is written beside it by enable.mjs at deploy.
const site = JSON.parse(readFileSync(join(__dirname, 'site.json'), 'utf8'));

export default async function (context, req) {
  const answer = createHandler(site, { log: (message) => context.log(message) });
  context.res = await answer(req.headers['x-ms-original-url'] ?? req.url);
}
