// The first-run guided tour's one data module -- no React import, modelled on
// components/trends/exerciseMetrics.js. ProductTour.jsx is the only consumer that renders any of
// this; everything here is plain data so it can be unit tested without a render (jsdom computes no
// layout, so a render couldn't prove anything about placement anyway -- see tourPosition.js).
//
// Copy rule: every body is a POINTER, never a restatement of a rule the handbook
// (components/help/HelpTab.jsx) owns -- Epley, the 8-hour autoclose, the offline split, the
// duplicate-exercise rule. "The rest clock starts itself" is fine (it points at the handbook's
// rest section); "targets 90 seconds" would not be (that's the handbook's number to state, and a
// second copy of it here is a second place for the two to drift). Keeping the tour purely deictic
// is what stops it needing a row in .claude/rules/user-facing-help.md's "what invalidates the
// handbook" table -- a tour step never states a fact that file's table would need to track.

// The eight `data-tour-anchor` attribute values, one per step, applied at the real DOM elements
// listed in the table below. Exported so every component that carries one imports its value from
// here rather than typing the string twice -- a typo in either place is otherwise a silent
// no-spotlight with no error.
export const TOUR_ANCHORS = {
  LOG_TAB: 'log-tab', // TabsNav.jsx, the Log NavLink
  PEOPLE_BAR: 'people-bar', // PersonPillBar.jsx, the whole .person-pill-bar div
  EXERCISE_SEARCH: 'exercise-search', // ExercisePicker.jsx, the search input
  ADD_EXERCISE: 'add-exercise', // ExercisePicker.jsx, "+ Add your own exercise"
  SET_ENTRY: 'set-entry', // ExerciseDetail.jsx, .log-entry-card (.stepper-pair on the smallest phones)
  CUSTOMIZE_EXERCISE: 'customize-exercise', // ExerciseDetail.jsx, the Customize IconButton
  ROUTINES: 'routines', // RoutinesTab.jsx decides: Explore's first row of cards, its switch, or "New routine"
  ACCOUNT_MENU: 'account-menu', // UserMenu.jsx, the trigger button
};

// `screen` declares where each step needs the app arranged, applied by ProductTour's one effect
// keyed on stepIndex: navigate to `route`, or for `exercise: 'open'` to the tour exercise's own
// route (/app/log/exercise/<id>), when it differs from the current pathname. Declarative
// rather than an imperative switch is what makes stepping BACKWARDS re-arrange for free -- there is
// no separate "undo" path to keep in sync with the forward one.
// What step 5 shows in the steppers (`screen.sampleDraft`), so they aren't empty over a disabled
// "Enter a weight". Written as a 'user' draft, which is what keeps the prefill from stomping it; ProductTour's exit handler restores the person's own draft from its
// snapshot, as it always has. Nothing is logged: the tour never taps anything.
export const TOUR_SAMPLE_DRAFT = { weight: 95, reps: 8 };

export const TOUR_STEPS = [
  {
    id: 'log-tab',
    anchor: TOUR_ANCHORS.LOG_TAB,
    title: 'Everything starts on the Log tab',
    body: 'Pick or create an exercise, enter your weight/reps, and log your set.',
    screen: { route: '/app/log', exercise: 'none' },
  },
  {
    id: 'people-bar',
    anchor: TOUR_ANCHORS.PEOPLE_BAR,
    title: 'Everyone on one account',
    body: 'Add everyone in your household here. Tap their name to switch as you work out. Everyone’s numbers stay separate.',
    screen: { route: '/app/log', exercise: 'none' },
  },
  {
    id: 'exercise-search',
    anchor: TOUR_ANCHORS.EXERCISE_SEARCH,
    title: 'Search the whole library',
    body: 'Type here to search the whole library. What you favorite or log shows up below for next time.',
    screen: { route: '/app/log', exercise: 'none' },
  },
  {
    id: 'add-exercise',
    anchor: TOUR_ANCHORS.ADD_EXERCISE,
    title: 'Your gym’s odd machine',
    body: 'Can’t find your exercise in the library? Add your own here.',
    screen: { route: '/app/log', exercise: 'none' },
  },
  {
    id: 'set-entry',
    anchor: TOUR_ANCHORS.SET_ENTRY,
    title: 'Log each set',
    // The numbers and the button are one step, since logging is the main thing in the app (Nate, 2026-12-30).
    // The tour opens Barbell Back Squat, which expects a weight. On a first visit the box would be
    // empty and the button would read "Enter a weight", so this step puts a sample in
    // (TOUR_SAMPLE_DRAFT) and the exit handler puts the person's own draft back.
    body: 'Enter your weight and reps, then tap Log set. Next time they fill in for you, so a repeat set is one tap.',
    screen: { route: '/app/log', exercise: 'open', sampleDraft: true },
  },
  {
    id: 'customize-exercise',
    anchor: TOUR_ANCHORS.CUSTOMIZE_EXERCISE,
    title: 'Make it yours',
    body: 'Notes, tags, and setup numbers (like bar height and seat position) live behind here.',
    screen: { route: '/app/log', exercise: 'open' },
  },
  {
    id: 'routines',
    anchor: TOUR_ANCHORS.ROUTINES,
    title: 'Follow a plan, or make your own',
    // Making one with an AI (Plus) gets its words here once people can (ai-builds-programs; Nate, 2026-12-30).
    body: 'Explore programs and routines that are ready to go, or build your own in My routines.',
    screen: { route: '/app/routines', exercise: 'none' },
  },
  {
    id: 'account-menu',
    anchor: TOUR_ANCHORS.ACCOUNT_MENU,
    title: 'Settings and help live here',
    body: 'People, units, offline mode, the full handbook and a way to reach us.',
    screen: { route: '/app/log', exercise: 'none' },
  },
];
