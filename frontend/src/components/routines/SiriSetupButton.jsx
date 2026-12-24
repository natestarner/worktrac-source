import { useEffect, useState } from 'react';
import { showSiriSetup, voiceStartAppName } from '../../lib/native';
import Button from '../shared/Button';

// Help's way to Huddle's Siri switch. Only where Siri can start a routine at all: an iPhone too old for
// App Shortcuts has no such switch, and the button would do nothing there.
export default function SiriSetupButton() {
  const [canSetUp, setCanSetUp] = useState(false);

  useEffect(() => {
    let gone = false;
    voiceStartAppName().then((name) => {
      if (!gone) setCanSetUp(!!name);
    });
    return () => {
      gone = true;
    };
  }, []);

  return canSetUp ? (
    <Button size="sm" onClick={showSiriSetup}>
      Turn on Siri
    </Button>
  ) : null;
}
