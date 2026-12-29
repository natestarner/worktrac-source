import { useState } from 'react';
import { COVER_RATIO, framingFor, framingStyle } from '../../utils/coverPhoto';

// A cover photo in its 16:9 shape, as its creator framed it. `place` is for a place with a framing of its own
// (utils/coverPhoto.js); every place has the one today.
//
// `fallback` is what is drawn with no photo, or when this one can't be shown (offline, one this device has never
// opened): what the screen shows for a routine without one, so nothing is ever blank or broken. The same in
// every condition: it asks what the picture did, not whether there is a connection.
//
// Always decorative: the name is right beside it.
export default function CoverPicture({ cover, size = 'large', place, className = '', fallback = null }) {
  const [failed, setFailed] = useState(null);
  if (!cover || failed === cover[size]) return fallback;
  return (
    <div className={`cover-picture ${className}`} data-testid="cover-photo" aria-hidden="true">
      <img
        key={cover[size]}
        src={cover[size]}
        alt=""
        // Asked for by name, not opaquely, or the service worker can't keep it (vite.config.js).
        crossOrigin="anonymous"
        decoding="async"
        draggable={false}
        style={framingStyle(framingFor(cover, place), cover.width / cover.height, COVER_RATIO)}
        onError={() => setFailed(cover[size])}
      />
    </div>
  );
}
