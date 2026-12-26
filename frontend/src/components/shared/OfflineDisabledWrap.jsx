import { cloneElement } from 'react';
import { useUI } from '../../context/UIContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

// Greys out and disables a single entry-point control (a raw <button> or the shared <Button>)
// that requires a connection, adding a `title` tooltip as a desktop bonus. Clones the child in
// place rather than adding a wrapping DOM node, so it drops into an existing flex/grid layout
// (flex:1, width:100%, etc.) without disturbing the parent's sizing -- and unlike a wrapping
// <span title>, a plain `disabled` + `title` on the control itself is all that's needed here,
// since the primary targets (iPad/iPhone) have no hover to begin with.
// `when` lets a caller add a second condition beyond "offline" (e.g. SessionSummary only
// disables Remove offline if the entry has an already-synced set); omit it to disable on
// offline alone.
//
// `explain`: a tap says why, in a toast. A disabled button takes no tap at all, and a phone has no
// tooltip, so the first thing someone tries on a screen (New routine, + Add person) seemed broken
// (Duet, 2026-12-25). The control is then aria-disabled instead, which a screen reader announces the
// same way and Playwright treats as disabled.
export default function OfflineDisabledWrap({ children, message = 'Not available offline', when = true, explain = false }) {
  const online = useOnlineStatus();
  if (online || !when) return children;
  if (explain) return <ExplainOnTap message={message}>{children}</ExplainOnTap>;
  return cloneElement(children, {
    disabled: true,
    title: message,
    style: { ...(children.props.style || {}), opacity: 0.5, cursor: 'not-allowed' },
  });
}

function ExplainOnTap({ children, message }) {
  const { showToast } = useUI();
  return cloneElement(children, {
    'aria-disabled': true,
    title: message,
    onClick: (event) => {
      event?.preventDefault?.();
      showToast(message);
    },
    style: { ...(children.props.style || {}), opacity: 0.5, cursor: 'not-allowed' },
  });
}
