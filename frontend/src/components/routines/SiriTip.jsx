import { useEffect, useState } from 'react';
import { voiceStartAppName } from '../../lib/native';
import IconButton from '../shared/IconButton';
import { IconClose, IconMic } from '../shared/icons';
import { dismissSiriTip, isSiriTipDismissed } from './siriTipDismissal';

// One quiet line on the Routines page saying what to tell Siri, with one of the person's own
// routines in it, because Siri only listens for the app's name in the phrase. Gone for good on this
// device once closed, or once a routine has been started by voice (VoiceStarts.jsx).
//
// Drawn here rather than with Apple's own tip view: that one is a native view, which can't sit inside
// the page or scroll with it. Only an iPhone or iPad app new enough for App Shortcuts has a name to
// put in it, so on the web this never shows.
export default function SiriTip({ routineName }) {
  const [appName, setAppName] = useState(null);
  const [dismissed, setDismissed] = useState(isSiriTipDismissed);

  useEffect(() => {
    let gone = false;
    voiceStartAppName().then((name) => {
      if (!gone) setAppName(name);
    });
    return () => {
      gone = true;
    };
  }, []);

  if (!appName || dismissed || !routineName) return null;
  return (
    <div className="siri-tip" role="note">
      <IconMic size={18} className="siri-tip-icon" />
      <p className="siri-tip-text">
        Try <strong>&ldquo;Hey Siri, start {routineName} in {appName}&rdquo;</strong>
      </p>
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
