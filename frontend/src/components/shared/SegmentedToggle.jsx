import Spinner from './Spinner';

// The pill-group segmented control: Trends' range (4 weeks/12 weeks/All), and every
// choice on App Settings. Shared so they read as one control rather than
// lookalikes that drift apart -- App Settings had six hand-rolled copies, and only one of them told
// a screen reader which option was on (1.5 test pass, 2026-11-28). Each pill carries aria-pressed.
//
// Options are `{ label, value, ariaLabel? }`; `value` can be any type since selection compares by
// identity. `ariaLabel` names a pill where the label alone is ambiguous on its screen ("On" twice on
// App Settings) -- Playwright matches names as substrings, so keep them mutually non-containing.
//
// `fill` stretches the control to its container with the pills sharing the width evenly. Use it
// once there are more than ~3 options: at intrinsic width, five pills overflow a 390px phone and
// the last one gets clipped mid-word, which reads as a broken layout rather than as "scroll me".
//
// For a gated setting (App Settings): `disabled` greys every pill and `title` says why;
// `pendingValue` names the option whose save is in flight, which shows a spinner in place of its
// label (transparent, not hidden, so the pill keeps its name) while the rest stay undimmed.
// `className` adds a modifier (`seg-compact`: tighter pills for a row beside its own label).
//
// Geometry and colour come from the shared .seg/.seg-item classes in index.css, which TabsNav uses
// too. Anything that should look like a segmented control uses those classes; don't restyle here.
export default function SegmentedToggle({
  options,
  value,
  onChange,
  ariaLabel,
  fill = false,
  disabled = false,
  title,
  pendingValue,
  className,
  style,
  'data-tour-anchor': tourAnchor,
}) {
  const busy = pendingValue !== undefined && pendingValue !== null;
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      aria-busy={busy || undefined}
      className={['seg', fill && 'seg-fill', className].filter(Boolean).join(' ')}
      style={style}
      data-tour-anchor={tourAnchor}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        const pending = busy && opt.value === pendingValue;
        return (
          <button
            key={opt.label}
            onClick={() => onChange(opt.value)}
            aria-pressed={active}
            aria-label={opt.ariaLabel}
            disabled={disabled}
            title={title}
            className={['seg-item', active && 'is-active', 'pressable'].filter(Boolean).join(' ')}
            style={pending ? { position: 'relative' } : undefined}
          >
            {pending ? (
              <>
                <span style={{ opacity: 0 }}>{opt.label}</span>
                <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Spinner size={14} />
                </span>
              </>
            ) : (
              opt.label
            )}
          </button>
        );
      })}
    </div>
  );
}
