import { useCatalogById } from '../../hooks/useCatalogById';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { formatDateLabel, formatTime, toLocalDateStr } from '../../utils/datetime';
import { isWorkingSet } from '../../utils/formulas';
import { formatSetSpaced } from '../../utils/formatSet';
import Card from './Card';
import ExerciseThumb from './ExerciseThumb';
import { IconPhoneArrow } from './icons';

// "A" of two (Nate, 2026-12-31: it "needs to stand out a bit more, so the user knows it is not yet synced and only on
// the phone"): a sand band across the top of the card that holds what is waiting. The same words on every page.
export function NotSyncedBand({ count }) {
  const here = useMediaQuery('(min-width: 700px)') ? 'device' : 'phone';
  return (
    <div className="not-synced" role="status">
      <span className="not-synced-icon" aria-hidden="true">
        <IconPhoneArrow size={22} />
      </span>
      <div>
        <b>Not synced yet</b>
        <span>
          {count === 1
            ? `This is only on this ${here}. It syncs by itself once you’re back online.`
            : `These are only on this ${here}. They sync by themselves once you’re back online.`}
        </span>
      </div>
    </div>
  );
}

// What History, PRs, Family and an exercise's page show when all there is of it is still on this device, instead of
// "nothing logged". `workouts`: useWaitingWorkouts'; `who` on one names its person. `sets`: one exercise's page, so
// each says its sets rather than its exercises.
export default function WaitingWorkouts({ workouts, title = null, sets = false }) {
  const catalogById = useCatalogById();
  const many = workouts.length === 1 ? '1 workout' : `${workouts.length} workouts`;
  return (
    <section className="waiting-workouts">
      <h2>{title ?? `${many} waiting to sync`}</h2>
      <Card size="dense" className="waiting-workouts-card">
        <NotSyncedBand count={workouts.length} />
        <ul>
          {workouts.map(({ id, startedAt, entries, who }) => {
            const all = entries.flatMap((e) => e.sets);
            const working = all.filter(isWorkingSet).length; // as the end card and a synced workout count them
            const facts = [who, `${formatDateLabel(toLocalDateStr(startedAt))}, ${formatTime(startedAt)}`];
            if (!sets) facts.push(working === 1 ? '1 set' : `${working} sets`);
            return (
              <li key={id}>
                <span className="waiting-workouts-pictures" aria-hidden="true">
                  {entries.slice(0, 2).map((e) => (
                    <ExerciseThumb key={e.exerciseId} exercise={catalogById.get(e.exerciseId) ?? { name: e.exerciseName }} size={44} />
                  ))}
                </span>
                <div>
                  <strong>
                    {sets
                      ? all.map(formatSetSpaced).join(', ')
                      : entries.map((e) => catalogById.get(e.exerciseId)?.name ?? e.exerciseName).join(', ')}
                  </strong>
                  <span>{facts.filter(Boolean).join(' · ')}</span>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}
