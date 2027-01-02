import { isAssistedLoad, isBodyweightLoad } from './exerciseLoad';

// What an exercise is done WITH, for the routine builder's Equipment chip. Read from the NAME, plus
// the load type for the no-equipment case, because exercises carry no equipment field: the library
// names its equipment ("Dumbbell Bench Press", "Smith Machine Squat", "Banded Glute Bridge"), and a
// household's own exercise either does too or lands in Other. A filter, never a fact stored
// anywhere: nothing records it, so a better rule later reclassifies everything at once.
//
// One answer per exercise, the first rule that matches, in this order: the more specific
// equipment first, so "Smith Machine Bench Press" is a machine and "EZ-Bar Curl" a barbell.
export const EQUIPMENT = [
  { id: 'barbell', name: 'Barbell' },
  { id: 'dumbbell', name: 'Dumbbell' },
  { id: 'kettlebell', name: 'Kettlebell' },
  { id: 'cable', name: 'Cable' },
  { id: 'machine', name: 'Machine' },
  { id: 'band', name: 'Band' },
  { id: 'bodyweight', name: 'Bodyweight' },
  { id: 'other', name: 'Other' },
];

// [equipment id, test over the name's lowercase words joined by single spaces]. Words, not
// substrings: "bar" must not match "barbell" twice over, and "ring" must not match "string".
const RULES = [
  ['machine', /\b(machine|smith|leg press|hack squat|pec deck|treadmill|elliptical|stationary bike|air bike|rowing|rower|sled)\b/],
  ['cable', /\b(cable|pulldown|pushdown|crossover)\b/],
  ['kettlebell', /\b(kettlebell|kb)\b/],
  ['dumbbell', /\b(dumbbell|dumbbells|db)\b/],
  ['barbell', /\b(barbell|ez bar|ez|trap bar|t bar|landmine|straight bar)\b/],
  ['band', /\b(band|banded|bands)\b/],
];

// Library exercises whose names do not say it. Keyed by `words(name)`. Checked first, so an entry
// here is the answer whatever the rules below would say. Every name here is a library row, and
// exerciseEquipment.test.js checks the list still names real ones (a rename would leave it dead).
const NAMED = {
  dumbbell: [
    'arnold press', 'concentration curl', 'hammer curl', 'cross body hammer curl', 'incline hammer curl',
    'single arm hammer curl', 'preacher hammer curl', 'zottman curl', 'spider curl', 'renegade row',
    'farmer s carry', 'suitcase carry',
  ],
  barbell: [
    'close grip bench press', 'close grip incline bench press', 'pendlay row', 'romanian deadlift',
    'sumo deadlift', 'deficit deadlift', 'overhead squat', 'zercher squat', 'preacher curl', 'box squat',
    'front rack carry',
  ],
  machine: [
    'leg extension', 'single leg leg extension', 'lying leg curl', 'seated leg curl', 'seated calf raise',
    'chest supported row', 'skierg', 'stair climber',
  ],
  cable: ['face pull', 'pallof press'],
  kettlebell: ['turkish get up'],
  other: [
    'medicine ball slam', 'wall ball', 'exercise ball crunch', 'exercise ball knee tuck', 'exercise ball push up',
    'exercise ball wall squat', 'plate pinch', 'sandbag carry', 'wrist roller', 'battle ropes',
    'battle rope double slam', 'jump rope', 'rope climb', 'ab wheel rollout',
  ],
};
const NAMED_BY_WORDS = new Map(Object.entries(NAMED).flatMap(([id, names]) => names.map((n) => [n, id])));

// For the test that keeps the list above honest.
export function namedLibraryExercises() {
  return [...NAMED_BY_WORDS.keys()];
}

function words(name) {
  return (name || '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)
    .join(' ');
}

export function exerciseEquipment(exercise) {
  const text = words(exercise?.name);
  const named = NAMED_BY_WORDS.get(text);
  if (named) return named;
  for (const [id, test] of RULES) {
    if (test.test(text)) return id;
  }
  // Nothing named. A bodyweight exercise (pull-ups, planks) or a timed one with no equipment (a
  // run, a stretch) is bodyweight; anything else we cannot tell, so it says so.
  if (isBodyweightLoad(exercise?.loadType) || exercise?.trackingType === 'duration') return 'bodyweight';
  return 'other';
}

// The quiet line under a first set's empty weight: how to log it without one, where that makes sense.
// Nobody does a barbell squat or a cable row at bodyweight, so those don't say it (a typed 0 still logs).
// A barbell says the one thing a first-timer gets wrong instead: the bar is part of the weight. For
// dumbbells it is one of them, not the pair (Nate, 2027-01-01).
export function emptyWeightHint(exercise) {
  if (isAssistedLoad(exercise?.loadType)) return 'Enter 0 for no help';
  const equipment = exerciseEquipment(exercise);
  if (equipment === 'barbell') return 'Count the bar too';
  if (equipment === 'dumbbell') return 'The weight of one dumbbell';
  return ['kettlebell', 'cable', 'machine'].includes(equipment) ? null : 'Enter 0 for bodyweight';
}
