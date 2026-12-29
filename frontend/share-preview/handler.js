import { programFacts, programFromShared } from '../src/components/programs/sharedProgram';
import { routineFromShared } from '../src/components/routines/sharedRoutine';
import { exerciseCount, routineMeta } from '../src/utils/routineCard';
import { isTimedRoutine, roundsOf, routineTotal } from '../src/utils/timedSteps';

// The page a shared link answers with: the app's own index.html, with the routine's or program's name, a line about it
// and its picture in the tags a link preview reads (README.md). Everyone gets the same page, a person's
// browser included; the app then opens as it always does.
//
// Anything that goes wrong is the page unchanged. Its wait is short on purpose: a preview reader gives up
// after a few seconds, and a person is waiting for the app behind it.
const API_TIMEOUT_MS = 2500;
const LINK_PATH = /^\/([rp])\/([A-Za-z0-9]{10})\/?$/;

export function createHandler(site, { fetch = globalThis.fetch, log = () => {} } = {}) {
  return async function sharePreview(originalUrl) {
    const headers = {
      ...site.headers,
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      // How the deploy's check knows this answered, and not the site's own copy of the page.
      'X-Share-Preview': 'on',
    };
    const link = linkFrom(originalUrl);
    let body = site.html;
    if (link) {
      try {
        const shared = await readShared(site, link, fetch);
        if (shared) body = withPreview(site, link, shared);
      } catch (error) {
        log(`no preview for this link: ${error?.message ?? error}`);
      }
    }
    return { status: 200, headers, body };
  };
}

// The address the person opened. Azure passes it whole in x-ms-original-url; the function's own URL is the
// rewrite's.
function linkFrom(originalUrl) {
  try {
    const [path, kind, code] = LINK_PATH.exec(new URL(originalUrl, 'https://app.invalid').pathname) ?? [];
    if (!path) return null;
    const program = kind === 'p';
    return { path: `/${kind}/${code}`, api: `/api/${program ? 'shared-programs' : 'shared'}/${code}`, program };
  } catch {
    return null;
  }
}

async function readShared(site, link, fetch) {
  const response = await fetch(`${site.apiUrl}${link.api}/preview`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  return response.ok ? response.json() : null;
}

export function withPreview(site, link, shared) {
  const { line, picture } = link.program ? programPreview(shared) : routinePreview(shared);
  const title = shared.name.trim();
  if (!title) return site.html;
  const who = shared.sharedBy ? (shared.creator ? `By ${shared.sharedBy}` : `Shared by ${shared.sharedBy}`) : null;
  // The card's own line, with plain spaces: its no-break ones are for wrapping on our own screens.
  const description = [line, who].filter(Boolean).join(' · ').replace(/\u00a0/g, ' ');
  const tags = {
    'og:title': title,
    'og:description': description,
    'og:url': `${site.appOrigin}${link.path}`,
    'og:image': `${site.apiUrl}${link.api}/preview.jpg?${picture}`,
  };
  let html = site.html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)} · Huddle</title>`);
  for (const [property, content] of Object.entries(tags)) {
    html = html.replace(
      new RegExp(`<meta property="${property}" content="[^"]*"`),
      () => `<meta property="${property}" content="${escapeHtml(content)}"`,
    );
  }
  return html.replace('</head>', () =>
    [
      `<meta property="og:site_name" content="Huddle" />`,
      `<meta property="og:image:alt" content="${escapeHtml(`The ${link.program ? 'workouts' : 'exercises'} in ${title}`)}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="description" content="${escapeHtml(description)}" />`,
      `</head>`,
    ].join('\n    '),
  );
}

function routinePreview(shared) {
  const { routine } = routineFromShared(shared);
  const picture = pictureFacts(routine);
  picture.set('v', pictureVersion(shared.exercises));
  return { line: routineMeta(routine), picture };
}

// "6 weeks · 5 workouts a week · About 20 min". The server prints a program's own numbers on its picture.
function programPreview(shared) {
  const facts = programFacts(programFromShared(shared));
  const steps = shared.routines.flatMap((routine) => routine.exercises ?? []);
  return { line: [facts.lead, ...facts.rest].join(' · '), picture: new URLSearchParams({ v: pictureVersion(steps) }) };
}

// The numbers the picture prints (SharedRoutineImage.Facts), worked out here because the app's own code
// is where a routine's length is worked out. The same ones as the card's line: no length when nothing is
// timed, and no rounds on a standard routine, which doesn't play them.
function pictureFacts(routine) {
  const facts = new URLSearchParams({ exercises: exerciseCount(routine) });
  if (isTimedRoutine(routine)) {
    const { seconds } = routineTotal(routine.exercises, routine);
    if (seconds > 0) facts.set('min', Math.max(1, Math.round(seconds / 60)));
    if (roundsOf(routine) > 1) facts.set('rounds', roundsOf(routine));
  }
  return facts;
}

// Changes when the pictures in it do, so an app that keeps pictures by address asks for the new one.
function pictureVersion(steps) {
  let hash = 5381;
  for (const char of (steps ?? []).map((step) => step.imageKey ?? '').join(',')) {
    hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  }
  return hash.toString(36);
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
