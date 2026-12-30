import { useEffect, useState } from 'react';
import { COVER_RATIO, framingFor, framingStyle } from '../../utils/coverPhoto';

// How long a photo may take before it is asked for a second time.
export const ASK_AGAIN_MS = 10_000;

// A cover photo in its 16:9 shape, as its creator framed it. `place` is for a place with a framing of its own
// (utils/coverPhoto.js); every place has the one today.
//
// A photo shows once ALL of it is here. On a weak signal a download can stop partway without failing: the browser
// drew the top third and left it there, and a refresh could be handed the same stuck download (Nate, 2026-12-29).
// So one that is slow, or fails, is asked for once more under an address of its own, beside the first. Whichever is
// whole first is the one shown, so a photo that is only slow is never started over.
//
// `fallback` is what is drawn with no photo, or when neither ask got one (offline, one this device has never
// opened): what the screen shows for a routine without one, so nothing is ever blank or broken. The same in
// every condition: it asks what the picture did, not whether there is a connection.
//
// Always decorative: the name is right beside it.
export default function CoverPicture({ cover, size = 'large', ...props }) {
  if (!cover) return props.fallback ?? null;
  // Another photo starts afresh.
  return <Photo key={cover[size]} cover={cover} url={cover[size]} {...props} />;
}

function Photo({ cover, url, place, className = '', fallback = null }) {
  const [askedAgain, setAskedAgain] = useState(false);
  const [whole, setWhole] = useState(null);
  const [failed, setFailed] = useState([]);
  useEffect(() => {
    if (whole) return undefined;
    const timer = setTimeout(() => setAskedAgain(true), ASK_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [whole]);

  const again = `${url}?again`; // the service worker keeps either as the same photo (vite.config.js)
  if (failed.length === 2) return fallback;
  const asked = whole ? [whole] : askedAgain ? [url, again] : [url];
  return (
    <div className={`cover-picture ${className}`} data-testid="cover-photo" aria-hidden="true">
      {asked
        .filter((src) => !failed.includes(src))
        .map((src) => (
          <img
            key={src}
            src={src}
            alt=""
            // Asked for by name, not opaquely, or the service worker can't keep it (vite.config.js).
            crossOrigin="anonymous"
            decoding="async"
            draggable={false}
            className={whole ? undefined : 'is-coming'}
            style={framingStyle(framingFor(cover, place), cover.width / cover.height, COVER_RATIO)}
            onLoad={() => setWhole((first) => first ?? src)}
            onError={() => {
              setFailed((before) => [...before, src]);
              setAskedAgain(true);
            }}
          />
        ))}
    </div>
  );
}
