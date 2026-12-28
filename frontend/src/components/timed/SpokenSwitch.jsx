import Switch from '../shared/Switch';
import { primeCues } from '../../lib/cues';
import { speak, stopSpeaking } from '../../lib/native';
import { setSpeaksSteps, useSpeaksSteps } from '../../lib/spokenSteps';

// "Say the next exercise", in App settings and on top of the player's routine list: one switch, one setting, on
// this device. Turning it on says `sample` right away, so people hear the voice and find out then, not in the
// middle of a routine, that their phone is on silent. That tap is also what lets an iPhone's browser speak at all.
export default function SpokenSwitch({ sample = 'Next: Goblet squat' }) {
  const on = useSpeaksSteps();
  function change(next) {
    setSpeaksSteps(next);
    if (!next) {
      stopSpeaking();
      return;
    }
    primeCues();
    speak(sample);
  }
  return (
    <div className="settings-switch-row">
      <span className="settings-switch-label">Say the next exercise</span>
      <Switch label="Say the next exercise" checked={on} onChange={change} />
    </div>
  );
}
