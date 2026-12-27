import { useEffect, useRef, useState } from 'react';
import { leadRecord } from '../../utils/prCard';
import { recordNameForSet } from './PrBadge';
import PrBadge from './PrBadge';
import ExerciseThumb from './ExerciseThumb';
import PrClimbChart from './PrClimbChart';
import { formatShortDay } from '../../utils/datetime';
import { IconChevronLeft, IconChevronRight } from './icons';

// The "New PR!" card itself (Nate chose it 2026-12-26): the exercise's drawing with the record's own
// symbol, one large number, and what it beat. A second page, "Your climb", draws the earlier bests that led
// here, when there are at least two of them (utils/prCard.js#recordClimb).
//
// PRCelebration owns everything around it: the scrim, focus, Escape and every way out. This only draws, and
// tells its caller nothing. The rules it has to keep are there too; the ones that live here:
//
//   - A tap on the first page closes the card, like the scrim. The page's title is what ~18 e2e specs tap.
//   - The climb page swallows its taps: someone reading a graph is not leaving. Nice, Escape and the scrim
//     still close it from there.
//   - A swipe turns the page and never closes the card.

const COLORS = ['amber', 'orange', 'rust', 'cream'];

// The pieces that stay on the card: [left %, top px, turn, colour, size, round]. With Reduce Motion they are
// all of it.
const STILL = [
  [9, 58, 20, 1, 1.1], [19, 24, -30, 0, 1.15], [16, 112, 60, 2, 0.95, true], [28, 70, 15, 3, 0.8],
  [25, 142, -40, 0, 0.85], [37, 20, 45, 1, 0.8], [8, 160, 10, 1, 0.75], [66, 18, -20, 0, 0.9, true],
  [74, 62, 35, 1, 1.05], [84, 28, -50, 2, 1], [91, 84, 25, 0, 1.15], [77, 124, -15, 3, 0.85],
  [90, 148, 50, 2, 0.9, true], [71, 156, 70, 1, 0.75],
];

// The ones that fall down the whole screen. Fixed numbers from a small generator, so a re-render never
// throws them again and two devices look alike.
const FALLING = (() => {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: 64 }, (_, i) => ({
    left: (i * 61.8) % 100,
    delay: random() * 0.5,
    size: 0.7 + random() * 0.75,
    turn: random() * 360,
    spin: 300 + random() * 500,
    sway: -34 + random() * 68,
    duration: 1.9 + random() * 1.1,
    color: i % 4,
    round: i % 5 === 0,
  }));
})();

function pieceClass(color, round) {
  return `confetti-piece confetti-piece--${COLORS[color]}${round ? ' confetti-piece--round' : ''}`;
}

export function FallingConfetti() {
  return (
    <div className="confetti-fall" aria-hidden="true">
      {FALLING.map((p, i) => (
        <span
          key={i}
          className={pieceClass(p.color, p.round)}
          style={{
            left: `${p.left}%`,
            '--size': p.size,
            '--sway': `${p.sway}px`,
            '--turn': `${p.turn}deg`,
            '--spin': `${p.turn + p.spin}deg`,
            animationDuration: `${p.duration}s`,
            animationDelay: `${p.delay}s`,
          }}
        />
      ))}
    </div>
  );
}

function StillConfetti() {
  return (
    <div className="pr-card-still" aria-hidden="true">
      {STILL.map(([left, top, turn, color, size, round], i) => (
        <span
          key={i}
          className={pieceClass(color, round)}
          style={{ left: `${left}%`, '--top': top, '--size': size, transform: `rotate(${turn}deg)` }}
        />
      ))}
    </div>
  );
}

// The record's symbol on an amber disc. Hidden from a screen reader: the record's name is beside it.
function Symbol({ pr, size, className = '' }) {
  return (
    <span className={`pr-card-symbol ${className}`} aria-hidden="true">
      <PrBadge type={pr.type} set={pr.set} size={size} />
    </span>
  );
}

const nameOf = (pr) => pr.label ?? recordNameForSet(pr.type, pr.set);

// "262.5 lb" with the number large and its unit small. A time has no unit, and a long number steps down
// until it fits a 320px phone.
function BigNumber({ text }) {
  const [number, ...unit] = text.split(' ');
  const size = number.length > 7 ? ' pr-card-number--longest' : number.length > 5 ? ' pr-card-number--long' : '';
  return (
    <div className={`pr-card-number${size}`}>
      <span className="pr-card-digits">{number}</span>
      {unit.length > 0 && <span className="pr-card-unit"> {unit.join(' ')}</span>}
    </div>
  );
}

export default function NewPrCard({ celebration, titleId }) {
  const prs = celebration.prs || [];
  const climb = celebration.climb ?? null;
  const strip = useRef(null);
  const [page, setPage] = useState(0);
  // The page a button is taking us to, while the strip is still sliding there.
  const headingFor = useRef(null);

  function go(to) {
    const el = strip.current;
    if (!climb || !el) return;
    setPage(to);
    headingFor.current = to;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo?.({ left: to * el.clientWidth, behavior: calm ? 'auto' : 'smooth' });
  }

  function onScroll(event) {
    const { scrollLeft, clientWidth } = event.currentTarget;
    const at = Math.round(scrollLeft / clientWidth);
    if (headingFor.current != null && at !== headingFor.current) return;
    headingFor.current = null;
    setPage(at);
  }

  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (!climb) return undefined;
    function onKeyDown(event) {
      if (event.key === 'ArrowRight') goRef.current(1);
      if (event.key === 'ArrowLeft') goRef.current(0);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [climb]);

  const lead = leadRecord(prs);
  const others = prs.filter((pr) => pr !== lead);

  return (
    <>
      <div
        ref={strip}
        className={`pr-card-pages${climb ? '' : ' pr-card-pages--one'}`}
        onScroll={climb ? onScroll : undefined}
        // A finger on the strip takes over from a button's slide.
        onTouchStart={() => { headingFor.current = null; }}
      >
        <div className="pr-card-page" aria-hidden={page !== 0 || undefined}>
          <StillConfetti />
          <div className="pr-card-front">
            <div className="pr-card-top">
              <div className="pr-card-picture">
                <ExerciseThumb exercise={celebration.picture ?? { name: celebration.exerciseName }} large />
                {lead && <Symbol pr={lead} size={22} className="pr-card-symbol--lead" />}
              </div>
              <div id={titleId} className="pr-card-title">New PR!</div>
              <div className="pr-card-exercise">{celebration.exerciseName}</div>
            </div>
            <div className="pr-card-records">
              {lead && (
                <>
                  <BigNumber text={lead.valueText} />
                  <div className="pr-card-caption">{[nameOf(lead), lead.caption].filter(Boolean).join(' · ')}</div>
                  {lead.gain && <div className="pr-card-gain">Beat your best by {lead.gain.words}</div>}
                </>
              )}
              {others.length > 0 && (
                <ul className="pr-card-others">
                  {others.map((pr) => (
                    <li key={pr.type}>
                      <Symbol pr={pr} size={14} />
                      <span className="pr-card-other-name">{nameOf(pr)}</span>
                      <span className="pr-card-other-value">{pr.valueText}</span>
                      {pr.gain && <span className="pr-card-other-gain">{pr.gain.short}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
        {climb && (
          <div className="pr-card-page" aria-hidden={page !== 1 || undefined} onClick={(e) => e.stopPropagation()}>
            <div className="pr-card-climb">
              <div className="pr-card-climb-title">
                <Symbol pr={lead} size={17} className="pr-card-symbol--mid" />
                Your climb
              </div>
              <div className="pr-card-climb-what">{celebration.exerciseName} · {nameOf(lead)}</div>
              <PrClimbChart climb={climb} />
              <div className="pr-card-climb-gain">{climb.gain.short}</div>
              <div className="pr-card-climb-since">
                since {formatShortDay(climb.points[0].startedAt)}, over {climb.prs} {climb.prs === 1 ? 'PR' : 'PRs'}
              </div>
            </div>
          </div>
        )}
      </div>
      {climb && (
        <button
          type="button"
          className="pr-card-turn pressable"
          onClick={(e) => {
            e.stopPropagation();
            go(page === 0 ? 1 : 0);
          }}
        >
          {page === 1 && <IconChevronLeft size={17} />}
          <span className="pr-card-dots" aria-hidden="true">
            <i className={page === 0 ? 'on' : ''} />
            <i className={page === 1 ? 'on' : ''} />
          </span>
          {page === 0 ? 'See your climb' : 'Back to the record'}
          {page === 0 && <IconChevronRight size={17} />}
        </button>
      )}
    </>
  );
}
