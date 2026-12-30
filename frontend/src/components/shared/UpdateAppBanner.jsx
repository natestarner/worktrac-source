import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { NATIVE_BUILD_NUMBER } from '../../lib/appBuild';
import { externalLinkProps } from '../../lib/native';
import IconButton from './IconButton';
import { IconClose } from './icons';
import { closeUpdateFor, readUpdateClosedFor } from './updateAppDismissal';

// "A new version is ready" -- shown only in an App Store build older than the minimum the server
// says it still supports (/me's `client.minSupportedNativeBuild`, kept in the auth snapshot so an
// offline open remembers the last minimum it was told).
//
// A BANNER, never a gate, and it touches nothing: no write is refused, nothing in the outbox is
// discarded or paused, and logging carries on. Anything queued drains exactly as before, and keeps
// draining after the update -- the outbox is in WebKit storage, which a store update keeps.
// Updates are the person's to make; the most this may do is ask.
//
// One slim line with an X, like the other bars at the top (.status-bar; Nate, 2026-12-30: the old
// three-line one was "ugly"). Closed means closed on this device until the server raises the minimum
// again (updateAppDismissal.js).
//
// Not a platform branch: the web has no build number (NATIVE_BUILD_NUMBER is null), so the
// comparison is simply false there -- one code path, decided by data.
export function isBelowMinimum(build, minimum) {
  return Number.isInteger(build) && Number.isInteger(minimum) && minimum > 0 && build < minimum;
}

export default function UpdateAppBanner({ build = NATIVE_BUILD_NUMBER }) {
  const { client } = useAuth();
  const minimum = client?.minSupportedNativeBuild;
  const [closedFor, setClosedFor] = useState(readUpdateClosedFor);
  if (!isBelowMinimum(build, minimum) || closedFor >= minimum) return null;

  const storeUrl = client?.appStoreUrl;
  return (
    <div role="status" aria-live="polite" className="status-bar status-bar--update">
      <span className="status-bar-dot" aria-hidden="true" />
      <span className="status-bar-text">
        <b>A new version is ready</b>
      </span>
      {storeUrl ? (
        <a {...externalLinkProps(storeUrl, { leaveApp: true })} className="pressable status-bar-action">
          Update
        </a>
      ) : null}
      <IconButton
        icon={IconClose}
        size={18}
        label="Hide this message"
        className="status-bar-close"
        onClick={() => {
          closeUpdateFor(minimum);
          setClosedFor(minimum);
        }}
      />
    </div>
  );
}
