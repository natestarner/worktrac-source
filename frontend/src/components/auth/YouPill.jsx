import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { trackVisibleViewport } from '../../lib/visibleViewport';
import { colorByKey } from '../../utils/personColors';
import { NewPersonCircle } from '../shared/PersonCircle';
import { IconUser } from '../shared/icons';
import AuthBack from './AuthBack';

// The head of a sign-up page: the pill the person will have at the top of the app, filling in as they type and pick a
// color in the form under it (YouColors.jsx; Nate, 2026-12-30: "watch that pill seamlessly get placed at the top of the app where
// it will be permanently"). It is the app's own pill, at its own size, so entering the app only moves it
// (pillIntoApp.js). Decoration for a screen reader, which has the name's own field.
//
// From the first tap in a field it is its real size, and stays at the top of what a phone shows over its keyboard,
// with the form going by under it (`over`). It is what the person is making, so it is never out of sight while they do.
const SHORT_PX = 360; // an iPhone SE in Safari, keyboard up

export default function YouPill({ name, color, typing: startsTyping = false, onBack }) {
  const called = name.trim();
  const head = useRef(null);
  const [typing, setTyping] = useState(startsTyping);
  const [over, setOver] = useState(false);
  const [short, setShort] = useState(false);

  useEffect(() => {
    const onFocus = (e) => {
      if (e.target.matches?.('.auth-page input')) setTyping(true);
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, []);

  // Before the first paint, or the next page would be seen without its pill for a frame.
  useLayoutEffect(() => {
    if (!typing) return undefined;
    const vv = window.visualViewport;
    const stop = trackVisibleViewport(head.current, { onPage: true });
    let frame = 0;
    // Held away from its own place, the head has the form under it. A frame later, when it has been moved there.
    const measure = () => {
      frame = 0;
      if (!head.current) return;
      const { parentElement: card } = head.current;
      const own = card.getBoundingClientRect().top + card.clientTop + parseFloat(getComputedStyle(card).paddingTop);
      setOver(head.current.getBoundingClientRect().top - own > 1);
      if (vv) setShort(vv.height < SHORT_PX);
    };
    const look = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    look();
    window.addEventListener('scroll', look, { passive: true });
    vv?.addEventListener('scroll', look);
    vv?.addEventListener('resize', look);
    return () => {
      stop();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', look);
      vv?.removeEventListener('scroll', look);
      vv?.removeEventListener('resize', look);
    };
  }, [typing]);

  const is = [typing && 'typing', over && 'over', short && 'short'].filter(Boolean);
  return (
    <div ref={head} className={['you', ...is.map((state) => `you--${state}`)].join(' ')} style={{ '--you': colorByKey(color).hex }}>
      <span className="you-light" aria-hidden="true" />
      {onBack && <AuthBack onClick={onBack} />}
      <div className="you-pill-place" aria-hidden="true">
        <span className="person-pill person-pill--on you-pill" data-you-pill="">
          <span className="person-pill-avatar-wrap">
            <NewPersonCircle name={called} colorKey={color} size={26} />
            {!called && <IconUser size={16} className="you-nobody" />}
          </span>
          <span className="person-pill-name">{called || 'You'}</span>
        </span>
      </div>
    </div>
  );
}
