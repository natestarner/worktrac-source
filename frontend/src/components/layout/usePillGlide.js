import { useLayoutEffect, useRef } from 'react';
import { node, playMotion } from '../../lib/motion';

// Changing who is on screen: the raised pill glides over to them (docs/architecture/motion.md). It happens many times
// in a workout, so it is a fifth of a second, their screen is there at once, and only this moves. Moved and scaled,
// never resized, so it stays smooth while the whole page is being drawn for somebody else.

const GLIDE_MS = 190;

export function usePillGlide(rowRef, activeId) {
  const last = useRef(activeId);
  useLayoutEffect(() => {
    const row = rowRef.current;
    const from = row?.querySelector(`[data-person="${last.current}"]`);
    const to = row?.querySelector(`[data-person="${activeId}"]`);
    last.current = activeId;
    if (!from || !to || from === to) return undefined;
    return playMotion((play) => {
      const pill = play.add(row, node('person-pill person-pill--on person-pill-glide', { left: `${to.offsetLeft}px`, top: `${to.offsetTop}px`, width: `${to.offsetWidth}px`, height: `${to.offsetHeight}px` }));
      pill.setAttribute('aria-hidden', 'true');
      row.dataset.gliding = '';
      // Their own pill is there the moment the glide is gone. Its press transition would fade it in from nothing.
      play.undo(() => {
        to.style.transition = 'none';
        delete row.dataset.gliding;
        void to.offsetWidth;
        to.style.transition = '';
      });
      const across = from.offsetLeft + from.offsetWidth / 2 - (to.offsetLeft + to.offsetWidth / 2);
      play.move(pill, [{ transform: `translateX(${across}px) scaleX(${from.offsetWidth / to.offsetWidth})` }, { transform: 'none' }], { d: GLIDE_MS, ease: 'cubic-bezier(.3,0,.1,1)', fill: 'both' });
    });
  }, [rowRef, activeId]);
}
