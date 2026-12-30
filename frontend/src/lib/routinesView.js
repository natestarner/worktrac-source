// The view each person picked on the Routines tab (Routines, Programs or Explore), kept while Huddle stays open: a
// refresh, Back from a card and coming back from another tab all find it (Nate, 2026-12-29 and 12-30). It dies with
// the tab, so opening Huddle another day lands where RoutinesTab says.

const KEY = 'huddle-routines-view';

export function readRoutinesViews() {
  try {
    return JSON.parse(sessionStorage.getItem(KEY)) ?? {};
  } catch {
    return {};
  }
}

export function keepRoutinesView(personId, view) {
  const views = { ...readRoutinesViews(), [personId]: view };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(views));
  } catch {
    // Storage unavailable: it holds until the page is left.
  }
  return views;
}
