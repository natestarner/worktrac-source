import { useVoiceStartAppName } from '../../hooks/useVoiceStartAppName';
import { showSiriSetup } from '../../lib/native';
import Button from '../shared/Button';

// Help's way to Huddle's Siri switch. Only where Siri can start a routine at all: an iPhone too old for
// App Shortcuts has no such switch, and the button would do nothing there.
export default function SiriSetupButton() {

  return useVoiceStartAppName() ? (
    <Button size="sm" onClick={showSiriSetup}>
      Turn on Siri
    </Button>
  ) : null;
}
