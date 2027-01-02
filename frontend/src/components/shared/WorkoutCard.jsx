import { useRef, useState } from 'react';
import { useArrival } from '../../hooks/useArrival';
import { useSideScroll } from '../../hooks/useSideScroll';
import { doneText } from '../../utils/programWords';
import ProgramBar from '../programs/ProgramBar';
import { usePlayPeople } from '../timed/playPeople';
import lockupOnDark from '../../assets/huddle-lockup-horizontal-ondark.svg?inline'; // no request: without signal Safari flashed a broken one
import { FINISH_PACE, buildCard, dealCards } from './finishMotion';
import HuddleMark from './HuddleMark';
import { hideBroken } from '../../utils/missingPicture';

// The sentence, with its `emphasis` (a substring of it, or null) set in the highlight colour.
function Headline({ text, emphasis }) {
  const at = emphasis ? text.indexOf(emphasis) : -1;
  return (
    <p className="brand-card__headline">
      {at < 0 ? (
        text
      ) : (
        <>
          {text.slice(0, at)}
          <em>{emphasis}</em>
          {text.slice(at + emphasis.length)}
        </>
      )}
    </p>
  );
}

// Charcoal, the on-dark lockup, whose workout and when, then the numbers (.brand-card in
// index.css; the --brand-card-* tokens). The same object in light and dark mode, like the
// home-screen icon it matches. The mark in its corner is HuddleMark, never a third copy of the
// geometry (frontend-core.md), with its hairline pinned off: the ground is dark in both themes.
// `program`: the one this workout is part of, and how far along it is with this one done (programs/useProgramAfter.js).
// `arrives`: its numbers count in as it comes up (finishMotion.js).
export default function WorkoutCard({ personName, date, tiles, headline, program = null, arrives = false }) {
  const ref = useArrival(buildCard, { slower: FINISH_PACE, on: arrives });
  // "Your first workout this week" is the calendar's week, and reads as a contradiction over "Week 2 done".
  const says = program?.week && !headline?.emphasis ? null : headline;
  return (
    <div ref={ref} className="brand-card">
      <HuddleMark size={112} hairline="transparent" className="brand-card__mark" />
      <div className="brand-card__top">
        <img src={lockupOnDark} alt="Huddle" className="brand-card__lockup" onError={hideBroken} />
        <div className="brand-card__who">
          {personName && <div className="brand-card__name">{personName}</div>}
          {date}
        </div>
      </div>
      {/* The one true thing worth saying about this workout (utils/workoutHeadline.js), with the
          words that carry the news in the mark's amber. Absent whenever nothing can honestly be
          said -- History not on this device, say -- and then the card is the numbers alone. */}
      {says && <Headline {...says} />}
      <div className="brand-card__stats">
        {tiles.map((tile) => (
          <div key={tile.label} className="brand-card__stat">
            <span className="brand-card__value">{tile.value}</span>
            <span className="brand-card__label">{tile.label}</span>
          </div>
        ))}
      </div>
      {program && (
        <div className="brand-card__program">
          <div className="brand-card__program-line">
            <span>{program.name}</span>
            <strong>{doneText(program)}</strong>
          </div>
          <ProgramBar plan={program} />
          {program.week && (
            <p className="brand-card__program-week">
              <strong>Week {program.week} done</strong>
              {program.next && ` · ${program.next} is next`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// A family's cards after a timed routine (timed/TimedFinish.jsx), one page per person, side by side in a scroll-snap
// strip: a swipe is the browser's own scrolling (the "Last time" card's pager, index.css), with the edge of the next
// card in view. The dots under it page by tap and say whose card is up. With room for it two cards stand side by
// side and there is nothing to page; the cards hold only words, so a screen reader may read them all.
//
// The cards are dealt out as the page comes up (finishMotion.js); `ids` says whose each page is, `onPage` hears whose
// is up. Someone on their own gets their card alone.
export function CardPager({ ids, names, arrives = true, onPage, children }) {
  const pages = [children].flat(2).filter(Boolean);
  const [index, setIndex] = useState(0);
  const strip = useRef(null);
  const personOf = usePlayPeople();
  const { right } = useSideScroll(strip, pages.length);
  const pager = useArrival((play, el) => dealCards(play, el, ids.map(personOf)), { slower: FINISH_PACE, on: arrives });
  if (pages.length < 2) return pages[0] ?? null;
  function onScroll(e) {
    const el = e.currentTarget;
    // At the far end the last card is up, however little of a step the strip had left to give.
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
    const next = atEnd && el.scrollLeft > 0 ? pages.length - 1 : Math.round(el.scrollLeft / Math.max(1, stepOf(el)));
    if (next !== index) show(next);
  }
  function show(i) {
    setIndex(i);
    onPage?.(i);
  }
  function go(i) {
    show(i);
    const el = strip.current;
    el?.scrollTo?.({ left: i * stepOf(el), behavior: 'smooth' });
  }
  return (
    <div ref={pager} className={`end-sheet-pager${right ? ' end-sheet-pager--more' : ''}`}>
      <div ref={strip} className="summary-card-pager" onScroll={onScroll}>
        {pages.map((page, i) => (
          <div key={i} className="summary-card-page">
            {page}
          </div>
        ))}
      </div>
      <div className="end-sheet-pager-dots" role="group" aria-label="Each person's card">
        {pages.map((_, i) => (
          <button
            key={i}
            type="button"
            className={`end-sheet-pager-dot${i === index ? ' is-active' : ''}`}
            aria-label={`${names[i] ?? 'Someone'}'s card`}
            aria-current={i === index || undefined}
            onClick={() => go(i)}
          />
        ))}
      </div>
    </div>
  );
}

// From one card to the next, its gap included.
function stepOf(strip) {
  const [first, second] = strip.children;
  return second ? second.offsetLeft - first.offsetLeft : strip.clientWidth;
}
