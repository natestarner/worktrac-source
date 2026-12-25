import { routineFromShared } from '../src/components/routines/sharedRoutine';
import { exerciseCount, routineMeta } from '../src/utils/routineCard';
import { isTimedRoutine, roundsOf, routineTotal } from '../src/utils/timedSteps';

// The page a shared link answers with: the app's own index.html, with the routine's name, a line about it
// and its picture in the tags a link preview reads (README.md). Everyone gets the same page, a person's
// browser included; the app then opens as it always does.
//
// Anything that goes wrong is the page unchanged. Its wait is short on purpose: a preview reader gives up
// after a few seconds, and a person is waiting for the app behind it.
const API_TIMEOUT_MS = 2500;
const LINK_PATH = /^\/r\/([A-Za-z0-9]{10})\/?$/;

export function createHandler(site, { fetch = globalThis.fetch, log = () => {} } = {}) {
  return async function sharePreview(originalUrl) {
    const headers = {
      ...site.headers,
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      // How the deploy's check knows this answered, and not the site's own copy of the page.
      'X-Share-Preview': 'on',
    };
    const code = codeFrom(originalUrl);
    let body = site.html;
    if (code) {
      try {
        const shared = await readShared(site, code, fetch);
        if (shared) body = withPreview(site, code, shared);
      } catch (error) {
        log(`no preview for this link: ${error?.message ?? error}`);
      }
    }
    return { status: 200, headers, body };
  };
}

// The address the person opened. Azure passes it whole in x-ms-original-url; the function's own URL is the
// rewrite's.
function codeFrom(originalUrl) {
  try {
    return LINK_PATH.exec(new URL(originalUrl, 'https://app.invalid').pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function readShared(site, code, fetch) {
  const response = await fetch(`${site.apiUrl}/api/shared/${code}/preview`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  return response.ok ? response.json() : null;
}

export function withPreview(site, code, shared) {
  const { routine } = routineFromShared(shared);
  const title = routine.name.trim();
  if (!title) return site.html;
  const who = shared.sharedBy ? (shared.creator ? `By ${shared.sharedBy}` : `Shared by ${shared.sharedBy}`) : null;
  // The card's own line, with plain spaces: its no-break ones are for wrapping on our own screens.
  const description = [routineMeta(routine), who].filter(Boolean).join(' · ').replace(/\u00a0/g, ' ');
  const tags = {
    'og:title': title,
    'og:description': description,
    'og:url': `${site.appOrigin}/r/${code}`,
    'og:image': `${site.apiUrl}/api/shared/${code}/preview.jpg?${pictureFacts(routine)}&v=${pictureVersion(shared)}`,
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
      `<meta property="og:image:alt" content="${escapeHtml(`The exercises in ${title}`)}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="description" content="${escapeHtml(description)}" />`,
      `</head>`,
    ].join('\n    '),
  );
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

// Changes when the routine's pictures do, so an app that keeps pictures by address asks for the new one.
function pictureVersion(shared) {
  let hash = 5381;
  for (const char of (shared.exercises ?? []).map((step) => step.imageKey ?? '').join(',')) {
    hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  }
  return hash.toString(36);
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
