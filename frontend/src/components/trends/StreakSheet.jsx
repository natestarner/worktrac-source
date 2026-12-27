import Modal from '../shared/Modal';
import { addDays, formatDay } from '../../utils/dateRange';
import { streakWords } from './periodWords';

// What the weeks in a row mean, and since when. Free (`windowStart`) sees only its window, so it says nothing about a longest.
export default function StreakSheet({ overview, period, windowStart, onClose }) {
  const { currentStreakWeeks: weeks, streakMayBeLonger } = overview;
  const { weeks: longest, end } = period.longestStreak;
  return (
    <Modal title={streakWords(overview)} onClose={onClose} align="bottom" width={420} initialFocus="dialog">
      <dl className="trends-facts">
        <div>
          <dt>Since the week of</dt>
          <dd>
            {formatDay(addDays(period.lastTrainedWeek, -7 * (weeks - 1)))}
            {streakMayBeLonger && ' or before'}
          </dd>
        </div>
        {!windowStart && (
          <div>
            <dt>Your longest</dt>
            <dd>
              {longest} {longest === 1 ? 'week' : 'weeks'}
              {longest === weeks ? ', this one' : `, to ${formatDay(end, { month: 'short', year: 'numeric' })}`}
            </dd>
          </div>
        )}
      </dl>
      <p className="trends-sheet-note">
        One workout keeps a week going. Weeks start on Monday, and this week can&rsquo;t break it until it&rsquo;s over.
      </p>
    </Modal>
  );
}
