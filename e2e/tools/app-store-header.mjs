/* The App Store product page header (App Store Connect → version → Header and Search Results).
 *
 *   FAMILY_PHOTO=<jpg> PHONE_BEZEL=<png> node tools/app-store-header.mjs <shotsDir> <outDir>
 *
 *   shotsDir      a raw/ folder from app-store-shots.mjs (uses iphone-01-log-mid-workout, the 6.9"
 *                 capture)
 *   FAMILY_PHOTO  Adobe Stock #509656928, the family of four (Standard license), from the same shoot
 *                 as the photo in app-store-photo-panels.mjs
 *   PHONE_BEZEL   Apple's "iPhone 18 Pro Max - Black - Portrait.png" (Bezel-iPhone-18.dmg), the same
 *                 frame the panels use
 *   Neither input is in this repo, and neither may be: the repo is public, the photo is licensed to
 *   Huddle, and Apple licenses its frames for App Store mock-ups only (docs/app-store-submission.md).
 *
 * 21:9, 3840 x 1646 PNG, no transparency (creative-assets-specifications). Apple crops the header
 * differently per device, so the lockup and headline sit inside the ART SAFE AREA from Apple's own
 * template (creative_assets-templates.sketch, "Header - 3840x1646"): 1646 x 661, centred, at
 * x 1097-2743, y 493-1154. An iPhone shows the full height and ~86% of the width (x ~269-3571).
 *
 * 2026-12-24, the "Daylight" look, matching the App Store pictures Nate approved that day:
 *   - The cream ground, and the mark's four circles solid behind everything instead of faint.
 *   - The family of four seen through one big circle. The photo's dark gym ceiling cannot fade into
 *     cream (tried on the panels 2026-11-20: it always reads as a dark block), so the photo is
 *     CONTAINED in a shape, never faded into the ground.
 *   - The real log screen in Apple's iPhone frame, upright, rising from the bottom edge over Mom's
 *     arm, with the person switcher enlarged and lifted off it. Neither may cover a face.
 *   Kept from the 2026-11-21 header it replaces (a rounded card, an angled phone): the family photo and
 *   the words on the left. Rejected then, so they aren't proposed again: photo-only full-bleed headers,
 *   a photo on one side fading into charcoal, the father/son photo (it repeats screenshot 1 one scroll
 *   below), a couple instead of the family, terracotta grounds, the photo inside the headline's letters.
 *
 * No price, URL, copyright symbol or other platform anywhere. SAFE_AREA=1 draws the safe area (red)
 * and the iPhone's visible width (blue) on top, for checking only -- never upload that version.
 */
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [IN, OUT] = process.argv.slice(2);
const { FAMILY_PHOTO, PHONE_BEZEL } = process.env;
if (!IN || !OUT || !FAMILY_PHOTO || !PHONE_BEZEL) {
  throw new Error('usage: FAMILY_PHOTO=<jpg> PHONE_BEZEL=<png> node tools/app-store-header.mjs <shotsDir> <outDir>');
}
const [W, H] = [3840, 1646];
const SAFE = { x: 1097, y: 493, w: 1646, h: 661 };
const IPHONE_VISIBLE = { x: 269, w: 3302 };

const dataUrl = (file, type) => {
  if (!existsSync(file)) throw new Error(`missing ${file}`);
  return `data:${type};base64,${readFileSync(file).toString('base64')}`;
};
const lockup = dataUrl(
  new URL('../../frontend/src/assets/huddle-lockup-horizontal-onlight.svg', import.meta.url),
  'image/svg+xml',
);
const logShot = dataUrl(join(IN, 'iphone-01-log-mid-workout.png'), 'image/png');

// Apple's frame and its screen opening; the 6.9" capture is the opening's width, so it drops in
// 1:1 below a drawn status bar. A frame of any other size is refused.
const FRAME = { w: 1470, h: 3000, x: 75, y: 66, radius: 190, screenW: 1320, screenH: 2868, sbar: 162 };
const bezel = readFileSync(PHONE_BEZEL);
if (bezel.readUInt32BE(16) !== FRAME.w || bezel.readUInt32BE(20) !== FRAME.h) {
  throw new Error(`PHONE_BEZEL must be Apple's ${FRAME.w} x ${FRAME.h} portrait PNG`);
}
const bezelUrl = `data:image/png;base64,${bezel.toString('base64')}`;

// The family photo. Its people span x .08-.92 of the frame (heads from y ~.25), and the circle is
// placed by those fractions; a different photo would need them re-measured. The size check
// keeps that from happening silently.
const PHOTO = { w: 3399, h: 5098 };
const photo = readFileSync(FAMILY_PHOTO);
const jpegSize = (b) => {
  for (let i = 2; i < b.length;) {
    const marker = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  throw new Error(`${FAMILY_PHOTO} is not a JPEG`);
};
const [pw0, ph0] = jpegSize(photo);
if (pw0 !== PHOTO.w || ph0 !== PHOTO.h) {
  throw new Error(`FAMILY_PHOTO must be Adobe Stock #509656928 (${PHOTO.w} x ${PHOTO.h}); got ${pw0} x ${ph0}`);
}
const photoUrl = `data:image/jpeg;base64,${photo.toString('base64')}`;

// The photo seen through one of the mark's circles. `w` is the photo's drawn width, and focusX/focusY
// the point of it (as fractions) that sits at the circle's centre: all four heads clear the edge.
const DISC = { cx: 2940, cy: 823, r: 760 };
const DRAWN = { w: 1640, focusX: 0.51, focusY: 0.425 };
const discBg = `url('${photoUrl}') ${DISC.r - DRAWN.focusX * DRAWN.w}px ${DISC.r - (DRAWN.focusY * DRAWN.w * PHOTO.h) / PHOTO.w}px / ${DRAWN.w}px auto no-repeat`;

// The phone, upright: its left edge, its top edge and its drawn width.
const PHONE = { x: 1960, top: 880, w: 610 };
// The person switcher, enlarged and lifted off the screen: a crop of the same capture, in its CSS
// pixels (440 wide). Re-check it after any change to the app's header or person pills.
const SWITCHER = { crop: [12, 76, 306, 54], x: 1905, y: 1035, w: 720, pad: [17, 10] };
const SW_SCALE = (SWITCHER.w - 2 * SWITCHER.pad[0]) / SWITCHER.crop[2];

// The mark's circles, solid and lit from the upper left, behind the photo's.
const ORB = { amber: ['#fbc588', '#f0a052'], orange: ['#f79468', '#e2673b'], rust: ['#cf6d43', '#a94a25'] };
const circles = [[2230, 330, 240, 'amber'], [3680, 1330, 250, 'orange'], [3730, 420, 190, 'rust'], [1690, 1400, 90, 'orange']].map(([x, y, r, c]) =>
  `<i class="c" style="left:${x - r}px;top:${y - r}px;width:${2 * r}px;height:${2 * r}px;background:radial-gradient(circle at 34% 26%, ${ORB[c][0]}, ${ORB[c][1]} 78%)"></i>`).join('');

// Balance (2026-11-25). The words start at the safe area's LEFT edge and the photo runs well past its
// right one, so uncentred an iPhone, which shows x ~269-3571, drew ~830px of empty cream left of the
// headline and clipped the photo under the share button (Nate: "a lot of blank space to the left").
// CENTRE=1 moves the whole group so it sits in the middle of the frame; GROUP_SCALE shrinks it about
// that centre. The type then runs outside the safe area on the left, by an amount Nate accepted:
// ALLOW_OUTSIDE_SAFE=1 reports it past that instead of failing.
const CONTENT = { left: SAFE.x, right: DISC.cx + DISC.r, top: DISC.cy - DISC.r, bottom: DISC.cy + DISC.r };
const GROUP_SCALE = Number(process.env.GROUP_SCALE || 1); // Nate chose full size, centred (2026-11-25)
const CENTRE = process.env.CENTRE !== '0';
const origin = { x: (CONTENT.left + CONTENT.right) / 2, y: (CONTENT.top + CONTENT.bottom) / 2 };
// 75px right of centre: the headline then stays as close to Apple's safe area as the 2026-11 header's.
const shift = CENTRE ? { x: W / 2 - origin.x + 75, y: H / 2 - origin.y } : { x: 0, y: 0 };
const groupTransform = `translate(${shift.x}px, ${shift.y}px) scale(${GROUP_SCALE})`;

// Signal, Wi-Fi and battery, drawn as on the App Store pictures.
const statusIcons = `<span class="icons">
  <svg viewBox="0 0 34 22" width="70" height="44" fill="currentColor"><rect y="14" width="6" height="8" rx="1.5"/><rect x="9.3" y="10" width="6" height="12" rx="1.5"/><rect x="18.6" y="5" width="6" height="17" rx="1.5"/><rect x="27.9" width="6" height="22" rx="1.5"/></svg>
  <svg viewBox="0 0 30 22" width="62" height="44" fill="currentColor"><path d="M15 4.5c4.2 0 8 1.6 10.9 4.2l2.4-2.5C24.8 2.9 20.1 1 15 1S5.2 2.9 1.7 6.2l2.4 2.5C7 6.1 10.8 4.5 15 4.5z"/><path d="M15 11c2.4 0 4.6.9 6.3 2.4l2.4-2.5C21.4 8.8 18.3 7.6 15 7.6s-6.4 1.2-8.7 3.3l2.4 2.5c1.7-1.5 3.9-2.4 6.3-2.4z"/><path d="M15 17.4c.9 0 1.7.3 2.3.9L15 21l-2.3-2.7c.6-.6 1.4-.9 2.3-.9z"/></svg>
  <svg viewBox="0 0 84 38" width="84" height="38"><rect x="2" y="2" width="72" height="34" rx="11" fill="none" stroke="currentColor" stroke-width="4"/><rect x="8" y="8" width="54" height="22" rx="6" fill="currentColor"/><rect x="78" y="13" width="5" height="12" rx="2" fill="currentColor"/></svg>
</span>`;

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.setContent(`<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow:wght@600;700&display=block">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
  body { position: relative; font-family: 'Barlow', sans-serif;
    background: linear-gradient(180deg, #fbf7ef 0%, #f4ecdf 100%); }
  .c { position: absolute; border-radius: 50%; }
  .disc { position: absolute; left: ${DISC.cx - DISC.r}px; top: ${DISC.cy - DISC.r}px; width: ${2 * DISC.r}px; height: ${2 * DISC.r}px;
    border-radius: 50%; overflow: hidden; background: ${discBg}; box-shadow: 0 50px 90px rgba(92, 48, 22, 0.28); }
  /* Warm daylight over the photo, as on the pictures. */
  .disc::after { content: ''; position: absolute; inset: 0;
    background: radial-gradient(circle at 32% 20%, rgba(251, 197, 136, 0.3), rgba(226, 103, 59, 0.14) 78%); }
  .lift { position: absolute; left: ${SWITCHER.x}px; top: ${SWITCHER.y}px; width: ${SWITCHER.w}px;
    height: ${SWITCHER.crop[3] * SW_SCALE + 2 * SWITCHER.pad[1]}px; border-radius: 80px; overflow: hidden; background: #faf9f7;
    box-shadow: 0 0 0 2px rgba(28, 27, 25, 0.05), 0 32px 60px rgba(70, 34, 14, 0.34), 0 8px 18px rgba(70, 34, 14, 0.15); }
  .lift div { position: absolute; left: ${SWITCHER.pad[0]}px; top: ${SWITCHER.pad[1]}px; right: ${SWITCHER.pad[0]}px; bottom: ${SWITCHER.pad[1]}px;
    background: url('${logShot}') ${-SWITCHER.crop[0] * SW_SCALE}px ${-SWITCHER.crop[1] * SW_SCALE}px / ${440 * SW_SCALE}px auto no-repeat; }
  .safe { position: absolute; left: ${SAFE.x}px; top: ${SAFE.y}px; height: ${SAFE.h}px;
    display: flex; flex-direction: column; justify-content: center; align-items: flex-start; }
  .safe img { height: 132px; margin-bottom: 40px; }
  h1 { color: #1c1b19; font-size: 152px; font-weight: 700; letter-spacing: -0.028em; line-height: 0.98; }
  em { font-style: normal; color: #b5542d; }
  /* Apple's frame, unmodified; the capture sits behind its screen opening. */
  .dev { position: absolute; left: ${PHONE.x}px; top: ${PHONE.top}px; width: ${FRAME.w}px; height: ${FRAME.h}px;
    transform: scale(${PHONE.w / FRAME.w}); transform-origin: 0 0;
    filter: drop-shadow(0 100px 130px rgba(92, 48, 22, 0.32)); }
  .scr { position: absolute; left: ${FRAME.x}px; top: ${FRAME.y}px; width: ${FRAME.screenW}px; height: ${FRAME.screenH}px;
    background: #fff; overflow: hidden; border-radius: ${FRAME.radius}px; }
  .frame { position: absolute; left: 0; top: 0; width: ${FRAME.w}px; height: ${FRAME.h}px; }
  .sbar { height: ${FRAME.sbar}px; display: flex; justify-content: space-between; align-items: center;
    padding: 0 96px 0 150px; font: 600 54px 'Barlow', sans-serif; color: #1c1b19; background: #fff; }
  .icons { display: flex; align-items: center; gap: 16px; }
  .shot { display: block; width: ${FRAME.screenW}px; height: ${FRAME.screenH - FRAME.sbar}px; object-fit: cover; object-position: top; }
  .debug { position: absolute; display: ${process.env.SAFE_AREA === '1' ? 'block' : 'none'}; }
  .group { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px;
    transform-origin: ${origin.x}px ${origin.y}px; transform: ${groupTransform}; }
</style>
<div class="group">
${circles}
<div class="disc"></div>
<div class="dev"><div class="scr"><div class="sbar"><span>9:41</span>${statusIcons}</div><img class="shot" src="${logShot}"></div>
  <img class="frame" src="${bezelUrl}" alt=""></div>
<div class="lift"><div></div></div>
<div class="safe"><img src="${lockup}" alt="Huddle"><h1>One screen,<br><em>everyone’s</em><br>workout</h1></div>
</div>
<div class="debug" style="left:${SAFE.x}px;top:${SAFE.y}px;width:${SAFE.w}px;height:${SAFE.h}px;outline:6px dashed #d0021b"></div>
<div class="debug" style="left:${IPHONE_VISIBLE.x}px;top:0;width:${IPHONE_VISIBLE.w}px;height:${H}px;outline:6px dashed #00b7ff"></div>`);
await page.evaluate(() => document.fonts.ready);
await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
// The type must fit the safe area; fail loudly rather than ship a clipped headline.
const overflow = await page.evaluate(({ x, y, w, h }) => Math.max(0, ...[...document.querySelectorAll('.safe > *')].map((el) => {
  const r = el.getBoundingClientRect();
  return Math.max(x - r.left, r.right - (x + w), y - r.top, r.bottom - (y + h));
})), SAFE);
if (overflow > 0) {
  if (overflow > 420 && process.env.ALLOW_OUTSIDE_SAFE !== '1') throw new Error('header content overflows the art safe area by more than the chosen layout');
  console.log(`WARNING: the type runs ${Math.round(overflow)}px outside Apple's art safe area`);
}
// Where the group lands in an iPhone's view, so balance is a number rather than an impression.
const box = await page.evaluate(() => {
  const els = [...document.querySelectorAll('.safe > *, .disc')].map((e) => e.getBoundingClientRect());
  return { left: Math.min(...els.map((r) => r.left)), right: Math.max(...els.map((r) => r.right)) };
});
console.log(`iPhone view: ${Math.round(box.left - IPHONE_VISIBLE.x)}px clear on the left, ${Math.round(IPHONE_VISIBLE.x + IPHONE_VISIBLE.w - box.right)}px on the right`);
const name = process.env.SAFE_AREA === '1' ? 'header-21x9-SAFE-AREA-CHECK.png' : 'header-21x9.png';
const out = join(OUT, name);
await page.screenshot({ path: out });
const b = readFileSync(out);
if (b.readUInt32BE(16) !== W || b.readUInt32BE(20) !== H) throw new Error(`${out} is not ${W} x ${H}`);
if (b[25] !== 2) throw new Error(`${out} is not plain RGB (PNG colour type ${b[25]}); Apple rejects an alpha channel`);
console.log(name);
// IPHONE_PREVIEW=1 also writes what an iPhone shows (for review only; never upload it).
if (process.env.IPHONE_PREVIEW === '1') {
  await page.screenshot({ path: join(OUT, 'header-iphone-view.png'), clip: { x: IPHONE_VISIBLE.x, y: 0, width: IPHONE_VISIBLE.w, height: H } });
}
await browser.close();
