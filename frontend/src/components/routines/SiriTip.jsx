import { useState } from 'react';
import { useVoiceStartAppName } from '../../hooks/useVoiceStartAppName';
import { showSiriSetup } from '../../lib/native';
import Button from '../shared/Button';
import IconButton from '../shared/IconButton';
import { IconClose, IconMic } from '../shared/icons';
import { dismissSiriTip, isSiriTipDismissed } from './siriTipDismissal';

// One quiet line on the Routines page saying what to tell Siri, with one of the person's own
// routines in it, because Siri only listens for the app's name in the phrase. Stays until
// somebody closes it, then gone for good on this device. A start by voice used to put it away too, and with
// it the only "Not working?" (Nate, 2026-12-26). App settings, Siri, has both for good (SiriSection.jsx).
//
// It also says what Siri asks the first time, and to have the app open for it: with the app closed Siri
// may only answer that it "hasn't added support for that" (Nate, 2026-12-24). "Not working?" leads to
// the switch itself.
//
// Drawn here rather than with Apple's own tip view: that one is a native view, which can't sit inside
// the page or scroll with it. Only an iPhone or iPad app new enough for App Shortcuts has a name to
// put in it, so on the web this never shows.
export default function SiriTip({ routineName }) {
  const appName = useVoiceStartAppName();
  const [dismissed, setDismissed] = useState(isSiriTipDismissed);

  if (!appName || dismissed || !routineName) return null;
  return (
    <div className="siri-tip" role="note">
      <IconMic size={18} className="siri-tip-icon" />
      <div className="siri-tip-text">
        <p>
          Try <strong>&ldquo;Hey Siri, start {routineName} in {appName}&rdquo;</strong>
        </p>
        <p className="siri-tip-first">The first time, say it with {appName} open and tap Turn On.</p>
        <Button variant="ghost" size="sm" className="siri-tip-help" onClick={showSiriSetup}>
          Not working?
        </Button>
      </div>
      <IconButton
        icon={IconClose}
        label="Hide Siri tip"
        onClick={() => {
          dismissSiriTip();
          setDismissed(true);
        }}
      />
    </div>
  );
}
