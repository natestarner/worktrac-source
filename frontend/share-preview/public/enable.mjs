// Turns link previews on for one deploy (see ../README.md in worktrac-source). Runs in the deploy workflow,
// after config.json is in place and the origins are filled:
//
//   node frontend-build/share-preview/enable.mjs <site dir> <function dir> <config/env/site-origins.env>
//
// It takes the function out of the site, gives it the finished page to serve, and only then adds the
// routes that send shared links to it.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [site, functions, envFile] = process.argv.slice(2);
if (!site || !functions || !envFile) {
  console.error('usage: node enable.mjs <site dir> <function dir> <site-origins.env>');
  process.exit(2);
}

const fail = (message) => {
  console.error(`share-preview: ${message}`);
  process.exit(1);
};

const configPath = join(site, 'staticwebapp.config.json');
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const { apiUrl } = JSON.parse(readFileSync(join(site, 'config.json'), 'utf8'));
const appOrigin = /^APP_ORIGIN=(.*)$/m.exec(readFileSync(envFile, 'utf8'))?.[1].trim();
const html = readFileSync(join(site, 'index.html'), 'utf8');

if (!/^https:\/\/[a-z0-9.-]+$/.test(apiUrl ?? '')) fail(`config.json's apiUrl is not an https origin: ${apiUrl}`);
if (!/^https:\/\/[a-z0-9.-]+$/.test(appOrigin ?? '')) fail(`APP_ORIGIN is not an https origin: ${appOrigin}`);
if (html.includes('__APP_ORIGIN__')) fail('index.html still has its origin placeholder; fill the origins first');

const built = join(site, 'share-preview');
if (resolve(functions).startsWith(resolve(site))) fail('the function dir must be outside the site');
cpSync(built, functions, { recursive: true });
rmSync(join(functions, 'enable.mjs'));
rmSync(built, { recursive: true });

// Azure adds globalHeaders to files, not to what a function answers, so the function sends them itself.
writeFileSync(
  join(functions, 'share-preview', 'site.json'),
  JSON.stringify({ html, apiUrl, appOrigin, headers: config.globalHeaders ?? {} }),
);

const links = ['/r/*', '/p/*'].map((route) => ({ route, methods: ['GET', 'HEAD'], rewrite: '/api/share-preview' }));
config.routes = [...links, ...(config.routes ?? [])];
config.platform = { ...config.platform, apiRuntime: 'node:22' };
writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
console.log(`share-preview: on for ${appOrigin}/r/* and /p/*, reading ${apiUrl}`);
