import { useNavigate } from 'react-router-dom';
import { addDays, formatDay, weekdayNames } from '../../utils/dateRange';
import { isoDay, localDay, mondayOf } from '../../utils/statsFromHistory';
import Button from '../shared/Button';
import Card from '../shared/Card';
import { NotSyncedBand } from '../shared/WaitingWorkouts';

// Trends before the first workout: this week, Monday to Sunday as every chart here counts it, with today waiting to
// be filled in (Nate, 2026-12-30, "Pick your first one"). `name` is said when somebody else in the household could be
// meant. `waiting`: finished workouts still only on this device (useWaitingWorkouts), which fill in their days.
export default function FirstWeek({ name, zone, waiting = [] }) {
  const navigate = useNavigate();
  const today = localDay(Date.now(), zone);
  const monday = isoDay(mondayOf(today));
  const days = weekdayNames(1).map((weekday, i) => {
    const date = addDays(monday, i);
    return { date, weekday, when: date < isoDay(today) ? 'past' : date === isoDay(today) ? 'today' : 'ahead' };
  });
  const trained = new Set(waiting.map((w) => isoDay(localDay(Date.parse(w.startedAt), zone))));
  const count = waiting.length === 1 ? '1 workout' : `${waiting.length} workouts`;
  const allToday = [...trained].every((date) => date === isoDay(today));
  return (
    <section className="first-week" aria-labelledby="first-week">
      <h2 id="first-week">{name ? `${name}’s first week` : 'Your first week'}</h2>
      <p>{waiting.length > 0 ? `${count} ${allToday ? 'today' : 'so far'}.` : 'Finish a workout and today fills in.'}</p>
      <Card size="dense" className={waiting.length > 0 ? 'first-week-waiting' : ''}>
        {waiting.length > 0 && <NotSyncedBand count={waiting.length} />}
        <ol>
          {days.map(({ date, weekday, when }) => (
            <li key={date} data-when={when} data-trained={trained.has(date) || undefined} aria-current={when === 'today' ? 'date' : undefined} aria-label={trained.has(date) ? `${formatDay(date)}, trained` : formatDay(date)}>
              <b aria-hidden="true">{Number(date.slice(8))}</b>
              <span aria-hidden="true">{when === 'today' ? 'Today' : weekday.narrow}</span>
            </li>
          ))}
        </ol>
        <p>{waiting.length > 0 ? 'Your charts start as soon as you’re back online.' : 'Week by week, your charts grow from here.'}</p>
      </Card>
      <Button variant="primary" onClick={() => navigate('/app/log')}>
        Log a workout
      </Button>
    </section>
  );
}
