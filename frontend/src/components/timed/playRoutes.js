// The timed routine player's route (phase 4). A full page, like the routine builder, so the
// browser's Back (and the player's own minimize) leaves it the way it leaves any other screen, and
// the playing bar brings it back.
export const PLAY_PATH = '/app/play';

export function isPlayPath(pathname) {
  return typeof pathname === 'string' && (pathname === PLAY_PATH || pathname.startsWith(`${PLAY_PATH}/`));
}
