import { isAccountPage } from '../../utils/screenTitle';

// The timed routine player's route (phase 4). A full page, like the routine builder, so the
// browser's Back (and the player's own minimize) leaves it the way it leaves any other screen, and
// the playing bar brings it back.
export const PLAY_PATH = '/app/play';

// Following a family routine on your own phone (phase 6): an invitation's link and Join both land
// here (components/timed/FollowPage.jsx). The server builds the same path (EmailService#followUrl,
// RoutineInviteDelivery#messageFor).
export function followPath(groupKey, personId) {
  const base = `/app/follow/${encodeURIComponent(groupKey)}`;
  return personId == null ? base : `${base}?person=${encodeURIComponent(personId)}`;
}

export function isPlayPath(pathname) {
  return typeof pathname === 'string' && (pathname === PLAY_PATH || pathname.startsWith(`${PLAY_PATH}/`));
}

// Where a person switch lands. Their own last tab, except for the timed player, whose open or
// minimized state belongs to the device (TimedPlayContext): someone in this device's run opens on the
// player while it is open, and on their last Log screen while it is minimized, whatever tab they last
// left from. Anyone not in the run never lands on it. Nor on an account page, kept as a last tab before those
// became full pages: with no names on it, a tap on a name would open App settings.
export function pathOnSwitch(play, personId, lastTab, lastLogPath) {
  if (play.includes(personId) && !play.minimized) return PLAY_PATH;
  if (isPlayPath(lastTab) || isAccountPage(lastTab)) return lastLogPath || '/app/log';
  return lastTab;
}
