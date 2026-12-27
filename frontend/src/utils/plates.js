import { isAssistedLoad, isBodyweightLoad } from './exerciseLoad';
import { exerciseEquipment } from './exerciseEquipment';

// The plate calculator: which plates go on each side of the bar for a weight. Worked out here, on the
// device, from numbers already on screen, so it is the same with no signal.
//
// Heaviest first, the order they go on. 55 lb is in the list but off until a household turns it on:
// most gyms have none.
export const PLATE_SIZES = {
  lb: [55, 45, 35, 25, 10, 5, 2.5],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
};
const OFF_AT_FIRST = { lb: [55], kg: [] };

// No list of plates yet means an ordinary gym: every size it usually has, as many as it takes.
export function defaultPairs(unit) {
  return Object.fromEntries(PLATE_SIZES[unit].map((p) => [p, OFF_AT_FIRST[unit].includes(p) ? 0 : Infinity]));
}

const STANDARD_BAR = { lb: 45, kg: 20 };
const BARS_BY_NAME = [
  [/\bez\b/i, { lb: 25, kg: 10 }],
  [/\b(trap|hex)[ -]bar\b/i, { lb: 60, kg: 25 }],
];

// What the bar weighs until someone says otherwise.
export function defaultBarWeight(exercise, unit) {
  const named = BARS_BY_NAME.find(([test]) => test.test(exercise?.name || ''));
  return (named ? named[1] : STANDARD_BAR)[unit];
}

// Whether an exercise shows its plates without being asked: a bar loaded evenly on both sides. A T-bar
// and a landmine are loaded at one end, so "each side" would be wrong for them.
const ONE_END = /\b(landmine|t[ -]bar)\b/i;

export function usesBarByDefault(exercise) {
  if (!exercise || isBodyweightLoad(exercise.loadType) || isAssistedLoad(exercise.loadType)) return false;
  return exerciseEquipment(exercise) === 'barbell' && !ONE_END.test(exercise.name);
}

// Every plate is a whole number of these, in pounds and in kilos alike, so the sums below are exact.
const STEP = 1.25;

// The plates for one side, heaviest first, and the weight they really make:
//   { status, plates, total }
//   'exact'    the weight asked for
//   'closest'  not possible with these plates: the nearest that is, the lighter of two as near. It
//              can be the empty bar, so `plates` may be empty here too
//   'bar'      the weight is the bar's own, so nothing goes on it
//   'under'    lighter than the bar, so there is nothing to show
// `pairs` is how many pairs there are of each size (one of each pair goes on this side).
export function loadBar(weight, { unit, bar, pairs = defaultPairs(unit) }) {
  const target = Number(weight);
  if (!Number.isFinite(target) || target < bar) return { status: 'under', plates: [], total: bar };

  const sizes = PLATE_SIZES[unit].filter((p) => pairs[p] > 0);
  const wanted = (target - bar) / 2 / STEP;
  const top = Math.ceil(wanted) + (sizes[0] ?? 0) / STEP;

  // reach[i] marks every side made from sizes[i] and lighter. Built from the lightest up.
  const reach = Array(sizes.length + 1);
  reach[sizes.length] = new Uint8Array(top + 1);
  reach[sizes.length][0] = 1;
  for (let i = sizes.length - 1; i >= 0; i -= 1) {
    const size = sizes[i] / STEP;
    const used = new Array(top + 1).fill(Infinity);
    reach[i] = new Uint8Array(top + 1);
    for (let s = 0; s <= top; s += 1) {
      if (reach[i + 1][s]) used[s] = 0;
      else if (s >= size && used[s - size] < pairs[sizes[i]]) used[s] = used[s - size] + 1;
      reach[i][s] = used[s] < Infinity ? 1 : 0;
    }
  }

  let side = 0;
  for (let s = 0; s <= top; s += 1) {
    if (reach[0][s] && Math.abs(s - wanted) < Math.abs(side - wanted)) side = s;
  }

  // The heaviest plates that still get there, which is how people load a bar: 60 a side is
  // 45 + 10 + 5, not the 35 + 25 that would be one plate fewer.
  const plates = [];
  let left = side;
  sizes.forEach((plate, i) => {
    const size = plate / STEP;
    let count = Math.min(pairs[plate], Math.floor(left / size));
    while (!reach[i + 1][left - count * size]) count -= 1;
    for (let n = 0; n < count; n += 1) plates.push(plate);
    left -= count * size;
  });

  const total = bar + 2 * side * STEP;
  if (total !== target) return { status: 'closest', plates, total };
  return { status: side === 0 ? 'bar' : 'exact', plates, total };
}
