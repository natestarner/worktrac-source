// Huddle's own muscle outlines: the muscles js-rich-body-highlighter has no outline for (neck, hip
// flexors, abductors, adductors). bodyMapArt.js adds them to the library's registry, so the library
// draws and shades them exactly like its own. Adding a muscle to the body diagram is adding entries
// here -- the procedure is in .claude/rules/body-art.md ("Adding a muscle to the diagram").
//
// Each entry is one muscle on one body, traced on the SHIPPED body images (assets/body/*.webp):
//
//   id         unique across the registry; e2e selects shaded outlines by it. One per body:
//              `adductors_front` on the male art, `adductors_front_female` on the female.
//   name       what the outline is, anatomically ("Tensor fasciae latae")
//   group      the muscle code from utils/muscles.js that shades it
//   gender, view
//   points     the outline of the muscle on the LEFT half of the image (the person's right on the
//              front, their left on the back), in body-image pixels (1365 x 2048), going round the
//              shape. Mirrored across MIRROR_X for the other side, and drawn as one smooth closed
//              curve through every point (see `smoothClosedPath`). Trace on the
//              shipped female images, not the library's: hers are reshaped (bodyShape.js), and
//              these points are never moved again.
//   takesFrom  groups of LIBRARY outlines that already cover this area (the library's quadriceps
//              outline is the whole front of the thigh, adductors and all). clipToBody cuts this
//              outline out of theirs, so a quads exercise does not shade the adductors, and
//              shading both does not darken the overlap twice.
//
// Our outlines must not overlap one another: the cut is an even-odd clip, so two of them crossing
// the same library outline would cancel where they overlap. bodyOutlines.test.js checks it.
//
// Preview while tracing: `node scripts/preview-body-outlines.mjs` (every outline on every body,
// with a pixel grid) -- see its header.

export const PX2MM = 25.4 / 96; // the library's viewBox unit per body-image pixel

// The vertical line each body is mirrored across, in body-image pixels. Measured from the art (the
// midline of the sternum, navel and spine), not the image's centre (682.5).
export const MIRROR_X = {
  male: { front: 681.5, back: 682.5 },
  female: { front: 686, back: 682.5 },
};

export const OUTLINES = [
  // --- Neck: the sternocleidomastoid, from behind the jaw to the top of the sternum. The back of
  // the neck is the library's trapezius outline (traps), so the neck is drawn on the front only.
  {
    id: 'sternocleidomastoid',
    name: 'Sternocleidomastoid',
    group: 'neck',
    gender: 'male',
    view: 'front',
    points: [[618, 300], [626, 302], [634, 315], [643, 338], [652, 360], [661, 378], [668, 392], [655, 394], [640, 392], [632, 380], [623, 360], [615, 335], [613, 312]],
  },
  {
    id: 'sternocleidomastoid_female',
    name: 'Sternocleidomastoid',
    group: 'neck',
    gender: 'female',
    view: 'front',
    points: [[640, 348], [648, 352], [656, 370], [663, 392], [670, 415], [677, 438], [682, 452], [668, 454], [658, 452], [652, 438], [646, 418], [640, 395], [636, 372]],
  },

  // --- Hip flexors: the iliopsoas, in the hollow below the groin crease between the sartorius and
  // the adductors (the pectineus, below it, is drawn with the adductors).
  {
    id: 'iliopsoas',
    name: 'Iliopsoas',
    group: 'hip_flexors',
    gender: 'male',
    view: 'front',
    takesFrom: ['quads'],
    points: [[574, 924], [600, 950], [620, 972], [636, 992], [640, 1001], [620, 1001], [600, 1000], [585, 999], [580, 975], [577, 948]],
  },
  {
    id: 'iliopsoas_female',
    name: 'Iliopsoas',
    group: 'hip_flexors',
    gender: 'female',
    view: 'front',
    takesFrom: ['quads'],
    points: [[579, 928], [600, 950], [625, 974], [640, 987], [646, 997], [630, 1000], [615, 1001], [598, 1001], [592, 975], [585, 948]],
  },

  // --- Abductors: tensor fasciae latae at the front of the hip, gluteus medius above the glute
  // at the back.
  {
    id: 'tensor_fasciae_latae',
    name: 'Tensor fasciae latae',
    group: 'abductors',
    gender: 'male',
    view: 'front',
    takesFrom: ['quads'],
    points: [[518, 872], [527, 890], [536, 915], [545, 943], [553, 968], [548, 982], [532, 996], [513, 1013], [494, 1032], [484, 1040], [484, 1010], [490, 965], [497, 930], [505, 898]],
  },
  {
    id: 'tensor_fasciae_latae_female',
    name: 'Tensor fasciae latae',
    group: 'abductors',
    gender: 'female',
    view: 'front',
    takesFrom: ['quads'],
    points: [[545, 886], [552, 898], [556, 912], [550, 940], [543, 965], [535, 995], [528, 1020], [522, 1040], [510, 1048], [500, 1040], [500, 1010], [502, 975], [508, 945], [517, 918], [530, 898]],
  },
  {
    id: 'gluteus_medius',
    name: 'Gluteus medius',
    group: 'abductors',
    gender: 'male',
    view: 'back',
    takesFrom: ['glutes'],
    points: [[510, 862], [545, 862], [578, 864], [583, 871], [566, 882], [541, 901], [523, 926], [511, 961], [501, 968], [497, 925], [500, 886]],
  },
  {
    id: 'gluteus_medius_female',
    name: 'Gluteus medius',
    group: 'abductors',
    gender: 'female',
    view: 'back',
    takesFrom: ['glutes'],
    points: [[560, 869], [580, 869], [598, 871], [602, 880], [586, 889], [563, 906], [546, 927], [533, 950], [523, 963], [516, 950], [520, 915], [538, 884]],
  },

  // --- Adductors: the inner thigh, from the groin down the medial side of the sartorius (front),
  // and adductor magnus and gracilis between the hamstrings and the inner edge (back).
  {
    id: 'adductors_front',
    name: 'Adductors',
    group: 'adductors',
    gender: 'male',
    view: 'front',
    takesFrom: ['quads'],
    points: [[586, 1005], [612, 1006], [641, 1006], [650, 1025], [658, 1050], [663, 1080], [662, 1120], [657, 1170], [648, 1215], [638, 1256], [634, 1262], [630, 1245], [622, 1210], [613, 1165], [604, 1120], [596, 1080], [590, 1040]],
  },
  {
    id: 'adductors_front_female',
    name: 'Adductors',
    group: 'adductors',
    gender: 'female',
    view: 'front',
    takesFrom: ['quads'],
    points: [[598, 1006], [622, 1006], [647, 1004], [658, 1014], [668, 1035], [672, 1065], [670, 1100], [663, 1150], [654, 1195], [645, 1232], [638, 1262], [635, 1268], [632, 1240], [627, 1195], [620, 1150], [613, 1110], [606, 1075], [600, 1040]],
  },
  {
    id: 'adductors_back',
    name: 'Adductor magnus and gracilis',
    group: 'adductors',
    gender: 'male',
    view: 'back',
    takesFrom: ['hamstrings'],
    points: [[640, 1090], [653, 1078], [666, 1066], [669, 1110], [666, 1150], [658, 1195], [646, 1232], [632, 1262], [628, 1250], [636, 1220], [641, 1180], [643, 1140], [642, 1110]],
  },
  {
    id: 'adductors_back_female',
    name: 'Adductor magnus and gracilis',
    group: 'adductors',
    gender: 'female',
    view: 'back',
    takesFrom: ['hamstrings'],
    points: [[640, 1090], [652, 1080], [666, 1068], [667, 1105], [661, 1150], [652, 1195], [641, 1232], [630, 1262], [627, 1248], [633, 1215], [638, 1175], [640, 1135], [640, 1105]],
  },
];

const mirrorPoints = (points, cx) => points.map(([x, y]) => [2 * cx - x, y]).reverse();

// A closed Catmull-Rom spline through every point, as cubic Beziers in the library's viewBox units.
// Tracing points is far easier to do (and review) than hand-writing curve control points, and the
// curve passes through each point, so what was traced is where the edge is.
export function smoothClosedPath(points) {
  const n = points.length;
  const at = (i) => points[(i + n) % n];
  const fmt = (v) => String(Math.round(v * PX2MM * 1000) / 1000);
  const pt = ([x, y]) => `${fmt(x)} ${fmt(y)}`;
  let d = `M${pt(at(0))}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${pt(c1)} ${pt(c2)} ${pt(p2)}`;
  }
  return `${d} Z`;
}

// Both sides of an outline, in body-image pixels.
export function outlineSides(outline) {
  return [outline.points, mirrorPoints(outline.points, MIRROR_X[outline.gender][outline.view])];
}

// The library's registry entry (MuscleDefinition) for one of our outlines: both sides in one path,
// drawn with no offset, like the library's own outlines.
export function toDefinition(outline) {
  return {
    id: outline.id,
    name: outline.name,
    group: outline.group,
    gender: outline.gender,
    view: outline.view,
    side: null,
    d: outlineSides(outline).map(smoothClosedPath).join(' '),
  };
}

export const OUTLINE_DEFINITIONS = OUTLINES.map(toDefinition);
