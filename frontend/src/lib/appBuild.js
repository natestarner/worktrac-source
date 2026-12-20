// Which build this is, as a UTC "YYYY-MM-DD HH:MM" instant stamped at compile time by
// vite.config.js. package.json is "0.0.0" and no git SHA is available to the frontend build, so the
// build instant is the honest answer to "which deploy am I looking at".
//
// One definition, two consumers -- App Settings shows it, and Contact Us attaches it to a report.
// It was previously a module-local const in ContactTab, which meant the only place a person could
// read their own version was inside a disclosure panel they had to expand while filing a bug.
//
// `typeof` guarded rather than referenced directly: the define is a build-time substitution, so it
// simply does not exist under a bare `vite dev` module graph or in a Vitest run that skips the
// define, and an unguarded reference is a ReferenceError at import time rather than a missing
// string.
import { nativePlatform } from './native';

const BUILD_INSTANT = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : 'dev';

// The short commit this bundle was built from (vite.config.js): CI passes the PR's head commit, or
// main's on a rebuild; a local build reads the checkout's, else 'dev'. It is what tells Duet, Nate
// and support exactly which code a screen came from (loop 1, Dec 20, 2026).
export const APP_COMMIT = typeof __APP_COMMIT__ === 'string' && __APP_COMMIT__ ? __APP_COMMIT__ : 'dev';

// "1.4.0 (57)" in the App Store app, '' on the web (vite.config.js).
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

// ContactDiagnostics.appBuild is @Size(max = 40) on the server, and a longer value would fail
// validation for the WHOLE message -- a bug report refused because of its own diagnostics. Clamp
// rather than trust every future version string to stay short.
const APP_BUILD_MAX = 40;

// THE one way this build is named, wherever a person reads it: Help (Getting help), App Settings'
// About and Contact Us's diagnostics. App: "Version 2.0.0 (1a2b3c4)", the store's marketing version
// and the commit. Web: "Build 1a2b3c4". The store build number is left out of the words (the commit
// names the code more exactly); NATIVE_BUILD_NUMBER still carries it for the update check.
export function formatAppBuild(version, commit) {
  const marketing = (version ?? '').replace(/\s*\(\d+\)\s*$/, '');
  const full = marketing ? `Version ${marketing} (${commit})` : `Build ${commit}`;
  return full.slice(0, APP_BUILD_MAX);
}

export const APP_BUILD = formatAppBuild(APP_VERSION, APP_COMMIT);

// The store build number (57), or null on the web, which has no build to fall behind.
export function parseBuildNumber(version) {
  const match = /\((\d+)\)\s*$/.exec(version ?? '');
  return match ? Number(match[1]) : null;
}
export const NATIVE_BUILD_NUMBER = parseBuildNumber(APP_VERSION);

// Sent as X-Huddle-Client on every request (api/client.js) and logged beside each line on the
// server, so "which App Store builds are still calling us?" has an answer before anything is
// removed from the API. App: "ios/1.4.0+57". Web: "web/2026-10-21T01:00". Only characters the
// server's sanitizer keeps (RequestDiagnosticsFilter#sanitizeClient), so it is never dropped there.
export function formatClientId(version, platform, instant) {
  if (version) {
    const build = parseBuildNumber(version);
    const marketing = version.replace(/\s*\(\d+\)\s*$/, '');
    return `${platform}/${marketing}${build === null ? '' : `+${build}`}`.slice(0, 40);
  }
  return `web/${instant.replace(' ', 'T')}`.slice(0, 40);
}
export const CLIENT_ID = formatClientId(APP_VERSION, nativePlatform(), BUILD_INSTANT);
