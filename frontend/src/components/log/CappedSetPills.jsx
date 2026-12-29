import { useLayoutEffect, useRef, useState } from 'react';
import { formatSet } from '../../utils/formatSet';
import { pillsThatFit } from '../../utils/pillsThatFit';
import { toRuns } from '../../utils/setRuns';
import SetPillRow, { WarmupMark, pillClass } from '../shared/SetPillRow';

const ROWS = 3;

// A workout's sets on the summary card: three rows of pills at most, then "+5 more", so a ten-set day
// can't push Log set off the screen.
//
// The pills past the third row stay in the page, invisible and out of the way (.set-pill--beyond): their
// widths are what a turned phone or a resized window is measured from, and drawing the row a second time
// to measure it would put every set on the screen twice for a test or a screen reader. Where nothing can be
// measured, every set shows.
export default function CappedSetPills({ sets, collapseRuns = false, distanceStyle = null }) {
  const row = useRef(null);
  const more = useRef(null);
  const [open, setOpen] = useState(false);
  const [fits, setFits] = useState(Infinity);
  const runs = collapseRuns ? toRuns(sets) : sets.map((set) => ({ set, count: 1 }));
  const cappable = runs.length > ROWS;
  const shown = open ? runs.length : Math.min(fits, runs.length);
  const hiddenSets = runs.slice(shown).reduce((total, run) => total + run.count, 0);

  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return undefined;
    const measure = () => {
      const widths = [...el.querySelectorAll('.set-pill:not(.set-pill--more)')].map((pill) => pill.getBoundingClientRect().width);
      setFits(pillsThatFit(widths, {
        available: el.getBoundingClientRect().width,
        gap: parseFloat(getComputedStyle(el).columnGap) || 0,
        rows: ROWS,
        moreWidth: more.current?.getBoundingClientRect().width ?? 0,
      }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // A pill grows without the row growing: the app's own font arriving after a slow first load.
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
    // `shown`: the button has a width only once it is there, and its number can take one more digit.
  }, [sets, shown]);

  if (!cappable) return <SetPillRow sets={sets} style={{ marginTop: 2 }} collapseRuns={collapseRuns} distanceStyle={distanceStyle} />;
  return (
    <div ref={row} className="set-pill-row set-pill-row--capped">
      {runs.map(({ set, count }, i) => (
        <span key={collapseRuns ? i : (set.id ?? i)} className={i < shown ? pillClass(set) : `${pillClass(set)} set-pill--beyond`}>
          <WarmupMark set={set} />
          {count > 1 ? `${count}×${formatSet(set)}` : formatSet(set)}
        </span>
      ))}
      {(hiddenSets > 0 || (open && fits < runs.length)) && (
        <button
          ref={more}
          type="button"
          className="set-pill set-pill--more"
          aria-expanded={open}
          aria-label={open ? 'Less: sets' : `+${hiddenSets} more sets`}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Less' : `+${hiddenSets} more`}
        </button>
      )}
    </div>
  );
}
