// The 18 colors a person can have (Duet loop 6). Only the key is saved (people.color); the backend's
// PersonColor.java lists the same keys, so a color can be retuned here without touching data.
//
// One value for light and dark. A white initial is 4.6:1 or more on every one. In picker order, one
// row per group.
export const PERSON_COLOR_GROUPS = [
  [
    { key: 'brick', name: 'Brick', hex: '#a7423e' },
    { key: 'terracotta', name: 'Terracotta', hex: '#b8552f' },
    { key: 'amber', name: 'Amber', hex: '#a16519' },
    { key: 'bronze', name: 'Bronze', hex: '#7d6027' },
    { key: 'olive', name: 'Olive', hex: '#77782a' },
  ],
  [
    { key: 'fern', name: 'Fern', hex: '#467235' },
    { key: 'sage', name: 'Sage', hex: '#5e7c5e' },
    { key: 'teal', name: 'Teal', hex: '#2b7d6f' },
    { key: 'lagoon', name: 'Lagoon', hex: '#007d8f' },
  ],
  [
    { key: 'denim', name: 'Denim', hex: '#557593' },
    { key: 'blue', name: 'Blue', hex: '#3f6fb5' },
    { key: 'indigo', name: 'Indigo', hex: '#4b54a5' },
    { key: 'violet', name: 'Violet', hex: '#7a58b3' },
    { key: 'mauve', name: 'Mauve', hex: '#86688c' },
  ],
  [
    { key: 'plum', name: 'Plum', hex: '#84477c' },
    { key: 'berry', name: 'Berry', hex: '#a8436f' },
    { key: 'stone', name: 'Stone', hex: '#78695a' },
    { key: 'slate', name: 'Slate', hex: '#5b6470' },
  ],
];

const ALL = PERSON_COLOR_GROUPS.flat();
const BY_KEY = Object.fromEntries(ALL.map((c) => [c.key, c]));

// The eight colors people had by their place in the household, before anyone could choose.
const BY_PLACE = ['terracotta', 'blue', 'violet', 'teal', 'berry', 'bronze', 'fern', 'slate'];

// A new person's color walks those eight first, then the ten added with the picker (PersonColor.java).
const NEW_PERSON_ORDER = [...BY_PLACE, ...ALL.map((c) => c.key).filter((key) => !BY_PLACE.includes(key))];

// What signing up offers: the first eight. All 18 are on Profile.
export const SIGN_UP_COLORS = BY_PLACE.map((key) => BY_KEY[key]);

export const FALLBACK_COLOR = BY_KEY.slate;

export const colorByKey = (key) => BY_KEY[key] ?? FALLBACK_COLOR;

// What a person shows. With none saved (a people list cached before colors existed, or someone the old
// version added mid-deploy) it is the color of their place, the same one the migration saved. A key this
// build doesn't know (a newer server's) is Slate.
export const personColor = (person, place) => colorByKey(person.color ?? BY_PLACE[place % BY_PLACE.length]);

// The color a new person starts on: the first nobody has, or, once all 18 are taken, the first of those
// the fewest people have.
export function nextPersonColor(people) {
  const taken = {};
  people.forEach((p, i) => {
    const { key } = personColor(p, i);
    taken[key] = (taken[key] ?? 0) + 1;
  });
  const fewest = Math.min(...NEW_PERSON_ORDER.map((key) => taken[key] ?? 0));
  return NEW_PERSON_ORDER.find((key) => (taken[key] ?? 0) === fewest);
}
