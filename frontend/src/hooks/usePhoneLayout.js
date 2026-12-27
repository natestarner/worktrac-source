import { useMediaQuery } from './useMediaQuery';

// A phone turned on its side: a short, wide window on a screen whose shorter side is a phone's. The
// device is asked about here and nowhere else, because an iPad's split window with its keyboard up is as
// wide and as short, and must keep its layout. iOS reports the upright screen whichever way it is held
// (device-width), Android the turned one (device-height).
//
// ⚠️ index.css has this query too ("Phone chrome", "A phone on its side"); usePhoneLayout.test.jsx fails
// when the two differ.
const SIDEWAYS = '(orientation: landscape) and (min-width: 600px) and (max-height: 500px)';
export const PHONE_SIDEWAYS = `${SIDEWAYS} and (max-device-width: 599px), ${SIDEWAYS} and (max-device-height: 599px)`;
export const PHONE_UPRIGHT = '(max-width: 599px)';

// Whether this window gets the phone layout: tabs at the bottom (or down the left edge on its side), no
// logo row, and the account button at the end of the person bar. An iPad window squeezed to a phone's
// width is a phone here: upright, the window's width decides, never the device.
//
// This hook exists only for what CSS cannot do, which is putting the ONE account menu in one row or the
// other.
export function usePhoneLayout() {
  return useMediaQuery(`${PHONE_UPRIGHT}, ${PHONE_SIDEWAYS}`);
}

export function usePhoneSideways() {
  return useMediaQuery(PHONE_SIDEWAYS);
}
