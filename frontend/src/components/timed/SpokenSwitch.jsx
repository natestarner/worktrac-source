import { useState } from 'react';
import Switch from '../shared/Switch';
import { primeCues } from '../../lib/cues';
import { speak, stopSpeaking } from '../../lib/native';
import { setSpeaksSteps, useSpeaksSteps } from '../../lib/spokenSteps';

// "Voice cues" (the name and the line under it: Nate, 2026-12-29), in App settings and on top of the player's routine list: one switch, one setting, on
// this device. Turning it on says `sample` right away, so people hear the voice and find out then, not in the
// middle of a routine, that their phone is on silent. That tap is also what lets an iPhone's browser speak at all.
//
// A browser that doesn't speak is told on the spot: the switch goes back off and says so, never on and silent.
// `help` is for where the page around it doesn't already say what to check.
export default function SpokenSwitch({ sample = 'Next: Goblet squat', help = false }) {
  const on = useSpeaksSteps();
  const [silent, setSilent] = useState(false);
  async function change(next) {
    setSilent(false);
    setSpeaksSteps(next);
    if (!next) {
      stopSpeaking();
      return;
    }
    primeCues();
    if ((await speak(sample)) !== false) return;
    setSpeaksSteps(false);
    setSilent(true);
  }
  return (
    <div className="settings-switch-row spoken-switch">
      <div>
        <div className="settings-switch-label">Voice cues</div>
        <div className="spoken-switch-line">Hear what&rsquo;s next during timed routines.</div>
        <div role="status">
          {silent && (
            <div className="spoken-switch-line">
              This browser didn&rsquo;t speak, so voice cues are off. Try again, or use another browser.
            </div>
          )}
          {help && on && <div className="spoken-switch-line">Can&rsquo;t hear it? Check your volume and silent mode.</div>}
        </div>
      </div>
      <Switch label="Voice cues" checked={on} onChange={change} />
    </div>
  );
}
