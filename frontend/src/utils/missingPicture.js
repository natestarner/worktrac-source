import lockupOnDark from '../assets/huddle-lockup-horizontal-ondark.svg';
import { exerciseImageSrc } from './exerciseImage';

// A picture that isn't on this device and can't be fetched now: nothing, never the browser's broken-picture sign.
export function hideBroken(event) {
  event.currentTarget.style.visibility = 'hidden';
}

// The empty screens' drawings and the end card's logo, fetched while there is signal. On a browser's very first visit
// the offline worker doesn't look after the page yet, so losing signal then left them broken.
const NEEDED_OFFLINE = ['barbell-bench-press', 'barbell-back-squat', 'barbell-deadlift', 'push-up', 'air-squat', 'plank'];
export function fetchPicturesAhead() {
  for (const src of [lockupOnDark, ...NEEDED_OFFLINE.map((imageKey) => exerciseImageSrc({ imageKey }))]) new Image().src = src;
}
