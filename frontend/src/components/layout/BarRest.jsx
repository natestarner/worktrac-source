import { formatRestTime } from '../../utils/datetime';

// The rest clock in the bar at the bottom (RoutineBar, WorkoutBar). `rest` is SessionBar's reading of the
// timer: { elapsed, over, label }.
export default function BarRest({ rest }) {
  return (
    <span className="playing-bar-time" role="img" aria-label={rest.label}>
      <span className="playing-bar-time-value">{formatRestTime(rest.elapsed)}</span>
      <span className={`playing-bar-time-note${rest.over > 0 ? ' session-bar-over' : ''}`}>
        {rest.over > 0 ? `${formatRestTime(rest.over)} over` : 'rest'}
      </span>
    </span>
  );
}
