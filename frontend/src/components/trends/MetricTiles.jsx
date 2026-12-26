// The numbers along the bottom of a chart, each also the button that draws it. `options` are
// { value, label, number, empty? }: `empty` grays a zero, so a blank month doesn't shout.
export default function MetricTiles({ options, value, onChange, ariaLabel }) {
  return (
    <div className="seg seg-fill metric-tiles" role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          className={`seg-item pressable${option.value === value ? ' is-active' : ''}`}
          onClick={() => onChange(option.value)}
        >
          <span className={option.empty ? 'metric-tile-number is-empty' : 'metric-tile-number'}>{option.number}</span>{' '}
          {option.label}
        </button>
      ))}
    </div>
  );
}
