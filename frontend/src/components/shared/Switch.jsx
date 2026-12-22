// An on/off switch (Duet loop 5, N14): App settings' Off | On pairs became these. A real
// role="switch" button, so a screen reader hears "Offline mode, switch, on" and a keyboard toggles
// it with Space or Enter. `label` is its accessible name (keep names on one screen mutually
// non-containing, frontend-core.md). Geometry is .switch in index.css: 51x31 inside a 44px target.
export default function Switch({ checked, onChange, label, disabled = false, title, pending = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={pending || undefined}
      disabled={disabled}
      title={title}
      className={`switch pressable${checked ? ' is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-track" aria-hidden="true">
        <span className="switch-thumb" />
      </span>
    </button>
  );
}
