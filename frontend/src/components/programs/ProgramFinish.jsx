import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import lockupOnDark from '../../assets/huddle-lockup-horizontal-ondark.svg?inline'; // no request: without signal Safari flashed a broken one
import { useAppState } from '../../context/AppStateContext';
import { useArrival } from '../../hooks/useArrival';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useGallery } from '../../hooks/useGallery';
import { usePrograms } from '../../hooks/usePrograms';
import { useSomebodyElse } from '../../hooks/useSomebodyElse';
import { settle } from '../../lib/motion';
import { keepRoutinesView } from '../../lib/routinesView';
import { hideBroken } from '../../utils/missingPicture';
import { ROUTINES_PATH } from '../routines/routineRoutes';
import { fileAwayFromPage } from '../shared/finishMotion';
import Button from '../shared/Button';
import Card from '../shared/Card';
import SectionLabel from '../shared/SectionLabel';
import { IconChevronRight } from '../shared/icons';
import { PROGRAM_PACE, fillIn, wayIn } from './programFinishMotion';
import { useProgramActions } from './useProgramActions';

// The page after the last workout of a program (Nate, 2027-01-01; it was a small card inside "End this workout?").
// By now the workout is saved, so nothing here can lose anything: every way out is the same.
//
// `finishers`: { personId, personName, date, program } each, `program` being useProgramAfter's. More than one only after
// a timed routine done together, and then a page each, one after the other. `goesOn`: they ended the routine and kept the
// workout, so nothing flies into History yet.
export default function ProgramFinish({ finishers, goesOn = false, onClose }) {
  const ref = useRef(null);
  const [index, setIndex] = useState(0);
  const navigate = useNavigate();
  const { activePersonId } = useAppState();
  const after = finishers[index + 1] ?? null;
  const next = () => {
    if (!after) return onClose();
    ref.current.scrollTop = 0;
    return setIndex(index + 1);
  };
  const done = () => {
    if (!after && !goesOn) fileAwayFromPage(ref.current);
    next();
  };
  useDialogFocus(ref, done);

  function explore() {
    keepRoutinesView(activePersonId, 'explore');
    onClose();
    navigate(ROUTINES_PATH);
  }

  return createPortal(
    <div ref={ref} className="program-finish" role="dialog" aria-modal="true" aria-label="Program finished" tabIndex={-1} data-scroll-lock="" onPointerDown={settle}>
      <Finished
        key={finishers[index].personId}
        {...finishers[index]}
        first={index === 0}
        together={finishers.length > 1}
        after={after}
        onDone={done}
        onAgain={next}
        onExplore={explore}
      />
    </div>,
    document.body,
  );
}

// "45 min", "9h 20m", and "12h" from ten hours on, where the minutes say nothing and have no room on a small phone.
function totalTime(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes >= 600) return `${Math.round(minutes / 60)}h`;
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function Finished({ personId, personName, date, program: result, first, together, after, onDone, onAgain, onExplore }) {
  const { programs } = usePrograms(personId);
  const program = programs.find((p) => p.id === result.programId);
  const { startOver } = useProgramActions(personId, program);
  const gallery = useGallery();
  const somebodyElse = useSomebodyElse(personId);
  // A phone on its side has no room for the way in, and the second person has just seen it.
  const page = useArrival((play, el) => {
    const plays = first && result.piles.length > 0 && window.innerHeight > 520;
    play.from(el.parentElement, { opacity: 0 }, { d: 160 });
    if (plays) wayIn(result)(play, el, result);
    else fillIn(play, el);
  }, { slower: PROGRAM_PACE });

  const who = together ? personName : somebodyElse;
  const tiles = [
    { label: result.workouts === 1 ? 'workout' : 'workouts', value: result.workouts, counts: true },
    { label: result.weeks === 1 ? 'week' : 'weeks', value: result.weeks, counts: true },
    result.seconds && { label: 'total time', value: totalTime(result.seconds) },
  ].filter(Boolean);
  const nextSteps = [
    program && { id: 'again', name: 'Do it again', text: 'Starts from week 1.', go: () => startOver(onAgain) },
    gallery.programs.length > 0 && !after && { id: 'another', name: 'Find another program', text: 'Ready-made ones in Explore.', go: onExplore },
  ].filter(Boolean);

  return (
    <section ref={page} className="player player-finish player-finish--still program-finish-page">
      <div className="finish-head">
        <div className="finish-mark" aria-hidden="true">
          <svg viewBox="0 0 120 120">
            <circle className="finish-halo" cx="60" cy="60" r="56" />
            <circle className="finish-ring" cx="60" cy="60" r="46" />
            <path className="finish-check" d="M40 61 L54 75 L81 47" />
          </svg>
        </div>
        <h2 className="finish-title">{who ?? 'You'} finished {result.name}</h2>
      </div>

      <div className="brand-card program-finished">
        <div className="brand-card__top">
          <img src={lockupOnDark} alt="Huddle" className="brand-card__lockup" onError={hideBroken} />
          <div className="brand-card__who">
            {personName && <div className="brand-card__name">{personName}</div>}
            {date}
          </div>
        </div>
        <div className="brand-card__stats">
          {tiles.map((tile) => (
            <div key={tile.label} className="brand-card__stat">
              <span className="brand-card__value" data-counts={tile.counts || undefined}>{tile.value}</span>
              <span className="brand-card__label">{tile.label}</span>
            </div>
          ))}
        </div>
        {result.lifts.length > 0 && (
          <>
            <div className="program-finished-label" id="program-finished-lifts">Weight, first workout to last</div>
            <ul className="program-finished-lifts" aria-labelledby="program-finished-lifts">
              {result.lifts.map((lift) => (
                <li key={lift.exerciseId}>
                  <span>{lift.name}</span>
                  <strong>
                    {lift.from} <span aria-hidden="true">→</span>
                    <span className="sr-only">to</span>{' '}
                    <span className="program-finished-to" data-from={lift.from} data-to={lift.to}>{lift.to}</span> {lift.unit}
                  </strong>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {nextSteps.length > 0 && (
        <div className="finish-more">
          <SectionLabel>What next?</SectionLabel>
          <Card flush>
            {nextSteps.map(({ id, name, text, go }) => (
              <button key={id} type="button" className="settings-row program-finish-next pressable pressable-subtle" onClick={go}>
                <span className="settings-row-text">
                  <span className="settings-row-name">{name}</span>
                  <span className="settings-row-sub">{text}</span>
                </span>
                <IconChevronRight size={18} />
              </button>
            ))}
          </Card>
        </div>
      )}

      <div className="finish-actions">
        <div className="finish-buttons">
          <Button variant="primary" size="lg" onClick={onDone}>
            {after ? `Next: ${after.personName}` : 'Done'}
          </Button>
        </div>
      </div>
    </section>
  );
}
