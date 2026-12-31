import Card from '../shared/Card';
import { IconChevronRight, IconClock, IconLevel } from '../shared/icons';
import { formatDay } from '../../utils/dateRange';
import { windowLabel } from '../shared/historyWindowCopy';
import { count } from '../../utils/programWords';
import { setWeight } from './exerciseChart';

// "Worth a look": at most two plain facts nobody would find by scrolling (utils/worthALook.js has the rules). Facts,
// never advice, and no card at all when there is nothing to say.
const weeksText = (weeks) => `${weeks} ${weeks === 1 ? 'week' : 'weeks'}`;

function words(notice, unit, windowStart) {
  if (notice.kind === 'muscle') {
    return {
      title: `${notice.name}: nothing for ${weeksText(notice.weeks)}`,
      detail: `Last worked on ${formatDay(notice.lastDate)}`,
      Icon: IconClock,
    };
  }
  const { weightLb, reps, date } = notice.best;
  const set = weightLb > 0 ? `${setWeight(weightLb, unit)} × ${reps}` : count(reps, 'rep');
  return {
    title: `${notice.name} has been level for ${weeksText(notice.weeks)}`,
    detail: `${windowStart ? `Best in ${windowLabel(windowStart)}` : 'Your best'}: ${set} on ${formatDay(date)}`,
    Icon: IconLevel,
  };
}

export default function WorthALook({ notices, unit, windowStart, onOpenExercise, onOpenMuscle }) {
  if (!notices?.length) return null;
  return (
    <Card as="section" flush className="trends-list" data-testid="worth-a-look">
      <div className="trends-card-head">
        <h2 className="trends-card-title">Worth a look</h2>
      </div>
      <ul className="trends-rows">
        {notices.map((notice) => {
          const { title, detail, Icon } = words(notice, unit, windowStart);
          return (
            <li key={notice.kind}>
              <button
                type="button"
                className="trends-row pressable pressable-subtle"
                onClick={() => (notice.kind === 'muscle' ? onOpenMuscle(notice) : onOpenExercise(notice.exerciseId))}
              >
                <span className="trends-row-icon">
                  <Icon size={18} />
                </span>
                <span className="trends-row-text">
                  <span className="trends-row-name">{title}</span>{' '}
                  <span className="trends-row-detail">{detail}</span>
                </span>
                <IconChevronRight size={16} />
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
