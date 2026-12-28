import { isNativeApp } from '../../lib/native';

export const COVER_HINT = 'The picture on its card and at the top of its page.';

// On the web only, not in the App Store app: its photo picker also offers the camera, which iOS ends the app over
// unless the app declares it, and declaring it changes what Apple is told Huddle uses.
export const canChooseCover = () => !isNativeApp();
