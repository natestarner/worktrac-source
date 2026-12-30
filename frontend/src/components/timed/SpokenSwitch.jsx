import Switch from '../shared/Switch';
import { primeCues } from '../../lib/cues';
import { speak, stopSpeaking } from '../../lib/native';
import { setSpeaksSteps, useSpeaksSteps } from '../../lib/spokenSteps';

// "Voice cues" (the name and the line under it: Nate, 2026-12-29), in App settings and on top of the player's routine list: one switch, one setting, on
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
    <div className="settings-switch-row spoken-switch">
      <div>
        <div className="settings-switch-label">Voice cues</div>
        <div className="spoken-switch-line">Hear what&rsquo;s next during timed routines.</div>
      </div>
      <Switch label="Voice cues" checked={on} onChange={change} />
    </div>
  );
}
