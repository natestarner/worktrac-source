// A setting whose value is picked on a sheet of its own: the label on the left, the value on the right.
// `exceptions` ([{ name, text }]) are the exercises with a value of their own, a line each under it.
export default function SettingButton({ label, ariaLabel, value, exceptions = [], onClick }) {
  const said = exceptions.map(({ name, text }) => (text ? `, except ${name} ${text}` : `, ${name}`)).join('');
  return (
    <button
      type="button"
      className={`routine-step-setting pressable${exceptions.length > 0 ? ' routine-step-setting--exceptions' : ''}`}
      aria-label={`${ariaLabel} ${value}${said}`}
      onClick={onClick}
    >
      <span>{label}</span>
      <span className="routine-step-setting-value">{value}</span>
      {exceptions.map(({ name, text }) => (
        <span key={name} className="routine-step-setting-exception">
          <span>{text ? `Except ${name}` : name}</span>
          {text && <span className="routine-step-setting-value">{text}</span>}
        </span>
      ))}
    </button>
  );
}

// Something an exercise or circuit can have and doesn't yet: one quiet row, until it is wanted.
export function AddRow({ label, ariaLabel, onClick, buttonRef = null }) {
  return (
    <button type="button" ref={buttonRef} className="routine-step-setting routine-targets-add pressable" aria-label={ariaLabel} onClick={onClick}>
      <span>{label}</span>
      <span className="routine-step-setting-value">Add</span>
    </button>
  );
}
