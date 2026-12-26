import { useAppState } from '../../context/AppStateContext';
import { useRoutines } from '../../hooks/useRoutines';
import { showSiriSetup } from '../../lib/native';
import Button from '../shared/Button';
import Card from '../shared/Card';

// App settings → Siri (iPhone and iPad app only: there is no row without an app name). The tip on the
// Routines page goes for good once closed, and its "Not working?" went with it (Nate, 2026-12-26), so
// this is where the phrase and the way to Siri's switch always are. The phrase uses a routine of the
// person on screen, whose names Siri has. All of it works with no signal.
export default function SiriSection({ appName }) {
  const { activePersonId } = useAppState();
  const { routines } = useRoutines(activePersonId);
  return (
    <Card size="dense">
      <div style={mutedStyle}>Say</div>
      <div style={phraseStyle}>
        &ldquo;Hey Siri, start {routines[0]?.name ?? 'Leg Day'} in {appName}&rdquo;
      </div>
      <div style={mutedStyle}>
        Any of your routines works, by its name, and &ldquo;open&rdquo; starts it too. The first time, say it with {appName} open and tap Turn On.
      </div>
      <div style={helpStyle}>
        <div style={{ fontWeight: 'var(--weight-semibold)', marginBottom: 'var(--space-1)' }}>Not working?</div>
        <div style={{ ...mutedStyle, marginBottom: 'var(--space-3)' }}>
          Siri has its own switch for {appName}. Open it and turn it on.
        </div>
        <Button onClick={showSiriSetup} fullWidth>
          Open Siri&rsquo;s settings
        </Button>
      </div>
    </Card>
  );
}

const mutedStyle = { fontSize: 'var(--text-sm)', color: 'var(--color-muted)', lineHeight: 1.5 };
const phraseStyle = {
  fontSize: 'var(--text-lg)',
  fontWeight: 'var(--weight-bold)',
  lineHeight: 1.35,
  margin: 'var(--space-1) 0 var(--space-3)',
  overflowWrap: 'anywhere',
};
const helpStyle = { borderTop: '1px solid var(--color-border)', marginTop: 'var(--space-4)', paddingTop: 'var(--space-4)' };
