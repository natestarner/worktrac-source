import Switch from './Switch';

// On a sheet that puts something on a client's list (hooks/useCanBeTold.js says when). On unless switched off, since a
// routine nobody knows about is the usual reason it isn't started.
export default function LetThemKnow({ checked, onChange }) {
  return (
    <div className="copy-routine-notify">
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--weight-semibold)' }}>Let them know</div>
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginTop: 2 }}>
          A notification, or an email if they don&rsquo;t get those. One an hour at most.
        </div>
      </div>
      <Switch checked={checked} onChange={onChange} label="Let them know" />
    </div>
  );
}
