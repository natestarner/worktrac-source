import SegmentedToggle from '../shared/SegmentedToggle';
import { rangeOptions } from './periodWords';

// 4 weeks, 12 weeks or All (on Free 4 weeks or 90 days), for the whole of Trends and for an exercise's page alike: the choice carries over.
// It stays in view under the tab bar while the page scrolls, because on a phone the old one changed nothing
// anybody could see at the moment they tapped it (Nate, 2026-12-26).
export default function PeriodToggle({ weeks, onChange, windowStart }) {
  return (
    <div className="period-toggle">
      <SegmentedToggle options={rangeOptions(windowStart)} value={weeks} onChange={onChange} ariaLabel="Time range" fill />
    </div>
  );
}
