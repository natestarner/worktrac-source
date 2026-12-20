// Handing a link to the system share sheet (a shared routine's link; Duet loop 2, F).
//
// App: Capacitor's Share plugin (already in the app for exports, files.js), which opens the iOS
// share sheet. Web: the Web Share API where the browser has it (Safari on iPhone and iPad, Chrome on
// Android); a desktop browser without it offers only Copy link, which the caller always shows.
//
// Closing the sheet without picking anything is the person changing their mind, never an error.
import { isNativeApp } from './platform';
import { isShareCancel } from './files';

export function canShareLink() {
  if (isNativeApp()) return true;
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/** Opens the share sheet. Resolves true when something was shared, false when it was closed. */
export async function shareLink({ title, url }) {
  try {
    if (isNativeApp()) {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title, url });
    } else {
      await navigator.share({ title, url });
    }
    return true;
  } catch (error) {
    // The web's cancel is an AbortError; the plugin's says "Share canceled".
    if (error?.name === 'AbortError' || isShareCancel(error)) return false;
    throw error;
  }
}
