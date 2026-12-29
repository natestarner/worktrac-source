import { isAssistedLoad, isBodyweightLoad } from './exerciseLoad';
import { exerciseEquipment } from './exerciseEquipment';
import { convertWeight } from './formulas';

// The plate calculator: which plates go on each side of the bar for a weight. Worked out here, on the
// device, from numbers already on screen, so it is the same with no signal.
//
// Heaviest first, the order they go on. 55 lb is in the list but off until a household turns it on:
// most gyms have none.
export const PLATE_SIZES = {
  lb: [55, 45, 35, 25, 10, 5, 2.5],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
};
// Change plates, for steps smaller than 5 lb (2.5 kg). Few people own any, so a household has none until it
// says so, whether it lists its other plates or not.
export const CHANGE_SIZES = {
  lb: [1.25, 1, 0.75, 0.5, 0.25],
  kg: [1, 0.75, 0.5, 0.25],
};
const OFF_AT_FIRST = { lb: [55], kg: [] };

// No list of plates yet means an ordinary gym: every size it usually has, as many as it takes.
export function defaultPairs(unit) {
  return Object.fromEntries(PLATE_SIZES[unit].map((p) => [p, OFF_AT_FIRST[unit].includes(p) ? 0 : Infinity]));
}

// What that set is, in words, and where a household listing its own starts: one pair of each, two of 5 lb,
// which with the bar is the 300 lb set most home gyms begin with.
export const FULL_SET = {
  lb: '45, 35, 25, 10, 5 and 2.5 lb plates',
  kg: '25, 20, 15, 10, 5, 2.5 and 1.25 kg plates',
};
export const HOME_GYM_PAIRS = {
  lb: { 55: 0, 45: 1, 35: 1, 25: 1, 10: 1, 5: 2, 2.5: 1 },
  kg: { 25: 0, 20: 1, 15: 1, 10: 1, 5: 1, 2.5: 1, 1.25: 1 },
};
// PlatePairs.java's bound.
export const MAX_PAIRS = 20;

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

// Whether plates could go on it at all, so Customize offers the switch: a bar, a machine, or something of
// one's own whose name doesn't say. Never a dumbbell, a cable or a run.
export function canLoadPlates(exercise) {
  if (!exercise || exercise.trackingType === 'duration' || ONE_END.test(exercise.name)) return false;
  if (isBodyweightLoad(exercise.loadType) || isAssistedLoad(exercise.loadType)) return false;
  return ['barbell', 'machine', 'other'].includes(exerciseEquipment(exercise));
}

export function isMachine(exercise) {
  return exerciseEquipment(exercise) === 'machine';
}

// The bar this person uses here, in the household's unit. `exercise` is their row (PersonExerciseDto) with
// the catalog's loadType. An empty machine weighs nothing until they say what it weighs.
//
// A bar entered in the other unit becomes the bar of this one it stands for: 45 lb is a 20 kg bar, not a
// 20.4 kg one, which no plates could bring to a round number.
const CONVERTED_BAR_STEP = { lb: 5, kg: 2.5 };

// What − and + change a bar by: they come in 44, 35, 33 and 15 lb too.
export const BAR_STEP = { lb: 1, kg: 0.5 };

export function usualBarWeight(exercise, unit) {
  return isMachine(exercise) ? 0 : defaultBarWeight(exercise, unit);
}

export function barWeightFor(exercise, unit) {
  if (exercise.barWeight == null) return usualBarWeight(exercise, unit);
  const weight = Number(exercise.barWeight);
  if ((exercise.barUnit || 'lb') === unit) return weight;
  return Math.round(convertWeight(weight, exercise.barUnit || 'lb', unit) / CONVERTED_BAR_STEP[unit]) * CONVERTED_BAR_STEP[unit];
}

export function showsPlates(exercise) {
  return canLoadPlates(exercise) && (exercise.showPlates ?? usesBarByDefault(exercise));
}

// The household's own pairs of each size, or null for a full gym set (AccountDto.plates; an older snapshot has
// none). A list with only change plates in it is still a full gym set, with those beside it.
export function householdPairs(account, unit) {
  const own = account?.plates?.[unit];
  if (!own || !PLATE_SIZES[unit].some((p) => own[p] != null)) return null;
  return countsOf(PLATE_SIZES[unit], own);
}

export function householdChange(account, unit) {
  return countsOf(CHANGE_SIZES[unit], account?.plates?.[unit]);
}

function countsOf(sizes, own) {
  return Object.fromEntries(sizes.map((p) => [p, Number(own?.[p] ?? 0)]));
}

// What How-to shows for the weight on screen: { title, text, plates, unit }, or null where there is nothing to load.
export function platesForWeight(weight, { exercise, unit, account }) {
  if (!showsPlates(exercise)) return null;
  const machine = isMachine(exercise);
  const bar = barWeightFor(exercise, unit);
  const { status, plates, total } = loadBar(weight, {
    unit,
    bar,
    pairs: { ...(householdPairs(account, unit) ?? defaultPairs(unit)), ...householdChange(account, unit) },
  });
  const asked = `${Number(weight)}`;
  if (status === 'under' || total === 0) return null;

  const closest = status === 'closest' ? `, the closest to ${asked} your plates can make` : '';
  const load = { title: machine ? 'Load the machine' : 'Load the bar', plates, unit };
  if (plates.length === 0) return { ...load, text: `Just ${machine ? 'the machine' : `your ${bar} ${unit} bar`}${closest}` };
  const from = machine ? (bar > 0 ? `, counting the machine’s ${bar} ${unit}` : '') : ` with your ${bar} ${unit} bar`;
  return { ...load, text: `Each side · ${total} ${unit}${closest || from}` };
}

// Every plate is a whole number of these, in pounds and in kilos alike, so the sums below are exact.
const STEP = 0.25;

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

  const sizes = [...PLATE_SIZES[unit], ...CHANGE_SIZES[unit]].filter((p) => pairs[p] > 0);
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
