// A search is read from its best match down. Typed after scrolling the whole library, the page stayed where it was and
// opened on Incline and Smith Machine with "Barbell Bench Press" out of sight above (2.7's end user test, NEW-F3).
// Called as something is typed, never as a screen opens: coming Back to a search puts its own place back first.
export function showListFromTop() {
  if (window.scrollY > 0) window.scrollTo(0, 0);
}
