#!/usr/bin/env node
// Preview the body diagram's outlines on the shipped body images, for tracing a new muscle into
// src/components/exercise/bodyOutlines.js and checking it lands (.claude/rules/body-art.md, "Adding
// a muscle to the diagram").
//
//   node scripts/preview-body-outlines.mjs [options]
//
//   --out <dir>          where the PNGs go (default: ./body-outline-previews, git-ignored)
//   --gender male|female only this body (default: both)
//   --view front|back    only this view (default: both)
//   --region x0,y0,x1,y1 crop to this box, in body-image pixels (1365 x 2048), zoomed to ~1100px
//   --group <code>       draw only Huddle outlines of this muscle group
//   --grid               a pixel grid (every 25px, labelled every 100px) for reading coordinates
//   --dark               the dark-theme images
//   --plain              the art alone: no outlines, for reading the drawing's own muscle lines
//
// What it draws: every library outline in a faint colour per group (cut exactly as the app cuts
// them: the female ones reshaped, the regions a Huddle outline `takesFrom` removed), and every
// Huddle outline in cyan with a dark edge. Like the app, nothing is clipped to the body's
// silhouette here, so an outline that spills past the skin shows as spilling.
//
// Uses the Playwright install in e2e/ (cd e2e && npm ci) for its headless Chromium.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { MUSCLES as LIB_MUSCLES } from 'js-rich-body-highlighter';
import { reshapePath } from '../src/components/exercise/bodyShape.js';
import { OUTLINES, PX2MM, outlineSides, smoothClosedPath } from '../src/components/exercise/bodyOutlines.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(pathToFileURL(path.join(here, '../../e2e/package.json')));
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is not installed in e2e/. Run: cd e2e && npm ci');
  process.exit(1);
}

const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? undefined : argv[i + 1];
};
const flag = (name) => argv.includes(`--${name}`);

const outDir = path.resolve(opt('out') ?? 'body-outline-previews');
const genders = opt('gender') ? [opt('gender')] : ['male', 'female'];
const views = opt('view') ? [opt('view')] : ['front', 'back'];
const theme = flag('dark') ? 'dark' : 'light';
const region = (opt('region') ?? '0,0,1365,2048').split(',').map(Number);
const onlyGroup = opt('group');

const PALETTE = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#469990', '#9a6324', '#800000', '#000075'];
const groupColour = new Map();
const colourOf = (group) => {
  if (!groupColour.has(group)) groupColour.set(group, PALETTE[groupColour.size % PALETTE.length]);
  return groupColour.get(group);
};

function bodySvg(gender, view) {
  const [x0, y0, x1, y1] = region;
  const image = fs.readFileSync(path.join(here, `../src/assets/body/body-${gender}-${view}-${theme}.webp`)).toString('base64');
  const ours = OUTLINES.filter((o) => o.gender === gender && o.view === view);
  // A library outline loses every region a Huddle outline takes from its group (bodyMapArt's
  // clipToBody does the same in the app, with an even-odd clip).
  const taken = (group) => ours.filter((o) => (o.takesFrom ?? []).includes(group)).flatMap(outlineSides).map(smoothClosedPath).join(' ');
  let clipN = 0;
  const library = LIB_MUSCLES.filter((m) => m.gender === gender && m.view === view).map((m) => {
    const d = gender === 'female' ? reshapePath(m.d, m.offset, m.view) : m.d;
    const dx = (m.offset?.x ?? 0) * PX2MM;
    const dy = (m.offset?.y ?? 0) * PX2MM;
    const cut = taken(m.group);
    let clip = '';
    let defs = '';
    if (cut) {
      const id = `cut${clipN++}`;
      defs = `<clipPath id="${id}" clipPathUnits="userSpaceOnUse"><path clip-rule="evenodd" transform="translate(${-dx} ${-dy})" d="M-2000 -2000 H6000 V6000 H-2000 Z ${cut}"/></clipPath>`;
      clip = ` clip-path="url(#${id})"`;
    }
    const c = colourOf(m.group);
    return `${defs}<path d="${d}" transform="translate(${dx} ${dy})"${clip} fill="${c}" fill-opacity="0.25" stroke="${c}" stroke-width="0.4"/>`;
  });
  const huddle = ours
    .filter((o) => !onlyGroup || o.group === onlyGroup)
    .map((o) => `<path d="${outlineSides(o).map(smoothClosedPath).join(' ')}" fill="#00e5ff" fill-opacity="0.45" stroke="#002b36" stroke-width="0.35"/>`);
  let grid = '';
  if (flag('grid')) {
    for (let x = 0; x <= 1365; x += 25) {
      const major = x % 100 === 0;
      grid += `<line x1="${x}" y1="0" x2="${x}" y2="2048" stroke="${major ? '#000' : '#888'}" stroke-width="${major ? 0.8 : 0.3}" opacity="0.6"/>`;
      if (major) for (let y = 0; y <= 2048; y += 100) grid += `<text x="${x + 2}" y="${y + 10}" font-size="9" fill="#00f">${x}</text>`;
    }
    for (let y = 0; y <= 2048; y += 25) {
      const major = y % 100 === 0;
      grid += `<line x1="0" y1="${y}" x2="1365" y2="${y}" stroke="${major ? '#000' : '#888'}" stroke-width="${major ? 0.8 : 0.3}" opacity="0.6"/>`;
      if (major) for (let x = 0; x <= 1365; x += 100) grid += `<text x="${x + 2}" y="${y - 2}" font-size="9" fill="#c00">${y}</text>`;
    }
  }
  const w = x1 - x0;
  const h = y1 - y0;
  const scale = Math.max(1, Math.min(4, 1100 / w, 1100 / h));
  const outlines = flag('plain') ? '' : `<g transform="scale(${1 / PX2MM})">${library.join('')}${huddle.join('')}</g>`;
  return {
    width: Math.ceil(w * scale),
    height: Math.ceil(h * scale),
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="${x0} ${y0} ${w} ${h}">
      <image href="data:image/webp;base64,${image}" x="0" y="0" width="1365" height="2048"/>${outlines}${grid}</svg>`,
  };
}

fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
try {
  for (const gender of genders) {
    for (const view of views) {
      const { width, height, svg } = bodySvg(gender, view);
      const page = await browser.newPage({ viewport: { width, height } });
      await page.setContent(`<html><body style="margin:0">${svg}</body></html>`);
      const file = path.join(outDir, `${gender}-${view}${flag('dark') ? '-dark' : ''}.png`);
      await page.screenshot({ path: file });
      await page.close();
      console.log(file);
    }
  }
} finally {
  await browser.close();
}
