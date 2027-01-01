import BodyMap from '../exercise/BodyMap';
import ChartHelp from '../shared/ChartHelp';
import Card from '../shared/Card';
import Facts from '../shared/Facts';
import SectionLabel from '../shared/SectionLabel';
import { IconChevronRight } from '../shared/icons';
import { MUSCLE_MAP_HELP } from './chartHelp';
import { setsLabel, shadeFor } from '../../utils/muscleSets';
import MuscleMapOffNote from '../exercise/MuscleMapOffNote';
import { MUSCLE_MAP_OFF } from '../../hooks/useMuscleMap';

// Sets per muscle over the selected range, on a front and a back body, with the numbers beside them
// (utils/muscleSets.js has the rule). The list is the readout; the bodies are the at-a-glance
// version of the same numbers, so every shade on a body is also a row with a number and a name --
// nothing is said by colour alone.
//
// The two bodies sit behind the account-wide muscle highlighter setting (`muscleMap`,
// hooks/useMuscleMap.js), off by default. Off, MuscleMapOffNote takes their place and the
// sets-per-muscle list stays: it is numbers and names, and the setting is about the drawings.
//
// A row opens the exercises behind it (`onOpenMuscle`, MuscleSheet). `period` is the range in words.
//
// Follows the range toggle, like the chart at the top: "what have I been training lately" is a range
// question, unlike the consistency grid's fixed six months.

function bodyLabel(view, worked) {
  const side = view === 'front' ? 'Front' : 'Back';
  if (worked.length === 0) return `${side} of the body, no muscles shaded`;
  return `${side} of the body, shaded by sets per muscle`;
}

export default function MuscleMapCard({ muscleSets, period, onOpenMuscle, gender = 'male', muscleMap = MUSCLE_MAP_OFF }) {
  if (!muscleSets) return null;
  const { worked, notWorked, conditioning, unlisted } = muscleSets;
  const maxSets = worked[0]?.sets ?? 0;
  // The numbers' column is as wide as the longest of them, or "1,252.5" breaks at its point.
  const digits = Math.max(0, ...worked.map((m) => m.sets.toLocaleString('en-US').length));
  const levels = Object.fromEntries(worked.map((m) => [m.code, shadeFor(m.sets, maxSets)]));

  return (
    <Card size="dense" data-testid="muscle-map">
      <div className="trends-card-head" style={{ marginBottom: 12 }}>
        <h2 className="trends-card-title">
          <Facts parts={['Muscles worked', period]} />
        </h2>
        <ChartHelp help={MUSCLE_MAP_HELP} />
      </div>

      {/* Bodies above the list on a phone, beside it once the card is wide (a container query on
          .muscle-map-layout, so iPad split view gets the phone layout too). */}
      <div className="muscle-map-layout">
        <div className="muscle-map-grid">
          {muscleMap.on ? (
            <div className="muscle-map-bodies">
              <BodyMap levels={levels} gender={gender} view="front" label={bodyLabel('front', worked)} />
              <BodyMap levels={levels} gender={gender} view="back" label={bodyLabel('back', worked)} />
            </div>
          ) : (
            <MuscleMapOffNote muscleMap={muscleMap} />
          )}

          {worked.length > 0 && (
            <div className="muscle-map-readout">
              <SectionLabel as="h3">Sets per muscle</SectionLabel>
              <ol className="muscle-map-list" aria-label="Sets per muscle" style={{ '--digits': digits }}>
                {worked.map((m) => (
                  <li key={m.code} className="muscle-map-row pressable pressable-subtle">
                    {/* The button is the name, stretched over its whole row (index.css), so the row stays one
                        list item that reads "Chest, 3 sets". */}
                    <button type="button" className="muscle-map-name" aria-haspopup="dialog" onClick={() => onOpenMuscle(m)}>
                      {m.name}
                    </button>
                    <span className="muscle-map-track" aria-hidden="true">
                      <span
                        className="muscle-map-bar"
                        style={{ width: `${(m.sets / maxSets) * 100}%` }}
                      />
                    </span>
                    {/* The number alone keeps the bar wide on a 320px phone; the heading says what
                        it counts, and a screen reader still hears "3 sets". */}
                    <span className="muscle-map-sets">
                      {m.sets.toLocaleString('en-US')}
                      <span className="sr-only"> {m.sets === 1 ? 'set' : 'sets'}</span>
                    </span>
                    <IconChevronRight size={14} />
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </div>

      <div className="muscle-map-notes">
        {worked.length > 0 && notWorked.length > 0 && (
          <p>Not worked: {notWorked.map((m) => m.name).join(', ')}.</p>
        )}
        {conditioning > 0 && (
          <p>
            Plus {setsLabel(conditioning)} of conditioning (cardio, stretching or full body), which count toward
            no single muscle.
          </p>
        )}
        {unlisted.length > 0 && (
          <p>
            Not counted, because no muscles are listed for them:{' '}
            {unlisted.map((u) => `${u.name} (${setsLabel(u.sets)})`).join(', ')}. To add them, open
            the exercise on Log and tap Customize.
          </p>
        )}
      </div>
    </Card>
  );
}
