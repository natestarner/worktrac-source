// A creator's cover photo (CoverDto): { small, large, width, height, framings }. The photo is always kept
// whole. A framing says how a shape is filled from it: the point to centre on (x and y, 0 to 1 of the photo) and
// how far in (zoom, 1 to 3, over the size that just fills the shape). Pure.
//
// Nate, December 28: a photo is framed ONCE, for its card and its page, which are the same shape. That framing is
// ALL. A place that ever needs one of its own (a square, a tall card) asks for it by name and has it as soon as
// one is saved; until then it uses ALL. Nothing about the photo or the server changes for that.

export const COVER_RATIO = 16 / 9;
export const ZOOM_MAX = 3;
const ALL = 'ALL';
const CENTERED = { x: 0.5, y: 0.5, zoom: 1 };

export function framingFor(cover, place = ALL) {
  return cover?.framings?.[place] ?? cover?.framings?.[ALL] ?? CENTERED;
}

// How big the photo is drawn, in widths and heights of the shape it fills: 1 by 1 at least.
function drawnSize(photoRatio, zoom, shape) {
  return {
    width: Math.max(1, photoRatio / shape) * zoom,
    height: Math.max(1, shape / photoRatio) * zoom,
  };
}

const between = (least, value, most) => Math.min(most, Math.max(least, value));

// The nearest framing that leaves no edge of the shape empty.
export function clampFraming({ x, y, zoom }, photoRatio, shape = COVER_RATIO) {
  const z = between(1, zoom, ZOOM_MAX);
  const { width, height } = drawnSize(photoRatio, z, shape);
  return {
    x: between(0.5 / width, x, 1 - 0.5 / width),
    y: between(0.5 / height, y, 1 - 0.5 / height),
    zoom: z,
  };
}

// The photo moved by a drag, given as a share of the shape's own width and height.
export function movedBy(framing, dx, dy, photoRatio, shape = COVER_RATIO) {
  const { width, height } = drawnSize(photoRatio, framing.zoom, shape);
  return clampFraming({ ...framing, x: framing.x - dx / width, y: framing.y - dy / height }, photoRatio, shape);
}

// Zoomed about a point of the shape (0 to 1 across and down it), which stays under the fingers or the mouse.
export function zoomedBy(framing, times, at, photoRatio, shape = COVER_RATIO) {
  const zoom = between(1, framing.zoom * times, ZOOM_MAX);
  const from = drawnSize(photoRatio, framing.zoom, shape);
  const to = drawnSize(photoRatio, zoom, shape);
  return clampFraming(
    {
      x: framing.x + (at.x - 0.5) * (1 / from.width - 1 / to.width),
      y: framing.y + (at.y - 0.5) * (1 / from.height - 1 / to.height),
      zoom,
    },
    photoRatio,
    shape,
  );
}

// Which ways some of the photo is outside the shape, so that a drag can do something. A photo of the shape's own
// shape has none until it is zoomed.
export function roomToMove(framing, photoRatio, shape = COVER_RATIO) {
  const { width, height } = drawnSize(photoRatio, framing.zoom, shape);
  return { across: width > 1.005, down: height > 1.005 };
}

// The <img>'s place inside its shape, in percentages, so nothing is measured and it is right at every size.
export function framingStyle(framing, photoRatio, shape = COVER_RATIO) {
  const f = clampFraming(framing, photoRatio, shape);
  const { width, height } = drawnSize(photoRatio, f.zoom, shape);
  const percent = (n) => `${Math.round(n * 1e5) / 1e3}%`;
  return {
    width: percent(width),
    height: percent(height),
    left: percent(0.5 - f.x * width),
    top: percent(0.5 - f.y * height),
  };
}

// Zoomed in so far that a page on a tablet or a sharp phone would show it soft.
export function looksSoft(zoom, photoWidth, photoHeight, shape = COVER_RATIO) {
  return photoWidth / drawnSize(photoWidth / photoHeight, zoom, shape).width < 1000;
}
