// The timed routine player's route (phase 4). A full page, like the routine builder, so the
// browser's Back (and the player's own minimize) leaves it the way it leaves any other screen, and
// the playing bar brings it back.
export const PLAY_PATH = '/app/play';

export function isPlayPath(pathname) {
  return typeof pathname === 'string' && (pathname === PLAY_PATH || pathname.startsWith(`${PLAY_PATH}/`));
}

// Where a person switch lands. Their own last tab, except for the timed player, whose open or
// minimized state belongs to the device (TimedPlayContext): someone in this device's run opens on the
// player while it is open, and on their last Log screen while it is minimized, whatever tab they last
// left from. Anyone not in the run never lands on it.
export function pathOnSwitch(play, personId, lastTab, lastLogPath) {
  if (play.includes(personId) && !play.minimized) return PLAY_PATH;
  if (isPlayPath(lastTab)) return lastLogPath || '/app/log';
  return lastTab;
}
