import { useEffect, useRef, useState } from 'react';
import { ZOOM_MAX, framingStyle, movedBy } from '../../utils/coverPhoto';
import { IconZoomIn, IconZoomOut } from '../shared/icons';

const NUDGE = 0.04;
const KEYS = { ArrowLeft: [-NUDGE, 0], ArrowRight: [NUDGE, 0], ArrowUp: [0, -NUDGE], ArrowDown: [0, NUDGE] };

// The photo in its shape, moved with a finger, a mouse or the arrow keys, and zoomed with two fingers or a wheel
// (or ZoomSlider under the card). `framing` always fills the shape: `onChange` hands on what was asked for and
// its owner clamps it (utils/coverPhoto.js).
export default function CoverFramer({ photo, framing, onChange, onUnreadable }) {
  const box = useRef(null);
  const fingers = useRef(new Map());
  const [touched, setTouched] = useState(false);
  const ratio = photo.width / photo.height;
  // What a gesture moves on from: two moves can land before the screen draws the first.
  const at = useRef(framing);
  at.current = framing;
  const change = (next) => {
    at.current = next;
    onChange(next);
  };

  // React listens for wheels passively, and this one must not scroll the sheet too.
  const zoomBy = useRef(null);
  zoomBy.current = (times) => change({ ...at.current, zoom: Math.min(ZOOM_MAX, Math.max(1, at.current.zoom * times)) });
  useEffect(() => {
    const node = box.current;
    const onWheel = (e) => {
      e.preventDefault();
      zoomBy.current(Math.exp(-e.deltaY / 400));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);

  const spread = () => {
    const [a, b] = [...fingers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  };

  function onPointerDown(e) {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setTouched(true);
  }

  function onPointerMove(e) {
    const held = fingers.current.get(e.pointerId);
    if (!held) return;
    const pinching = fingers.current.size === 2;
    const before = pinching && spread();
    const share = 1 / fingers.current.size; // two fingers moving together move it once
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const { width, height } = box.current.getBoundingClientRect();
    change(movedBy(at.current, ((e.clientX - held.x) / width) * share, ((e.clientY - held.y) / height) * share, ratio));
    if (pinching) zoomBy.current(spread() / before);
  }

  const lift = (e) => fingers.current.delete(e.pointerId);

  return (
    <div
      ref={box}
      className="cover-picture cover-framer explore-card-photo"
      role="group"
      aria-label="Your photo. Arrow keys move it."
      data-testid="cover-framer"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={lift}
      onPointerCancel={lift}
      onKeyDown={(e) => {
        const by = KEYS[e.key];
        if (!by) return;
        e.preventDefault();
        change(movedBy(at.current, by[0], by[1], ratio));
      }}
    >
      <img src={photo.url} alt="" crossOrigin="anonymous" draggable={false} style={framingStyle(framing, ratio)} onError={onUnreadable} />
      <span className={`cover-framer-hint${touched ? ' cover-framer-hint--gone' : ''}`} aria-hidden="true">
        Drag to move, pinch to zoom
      </span>
    </div>
  );
}

export function ZoomSlider({ framing, onChange }) {
  return (
    <div className="cover-zoom">
      <IconZoomOut size={18} />
      <input
        type="range"
        min={1}
        max={ZOOM_MAX}
        step={0.01}
        value={framing.zoom}
        aria-label="Zoom"
        aria-valuetext={`${Math.round(framing.zoom * 100)}%`}
        style={{ '--zoomed': `${((framing.zoom - 1) / (ZOOM_MAX - 1)) * 100}%` }}
        onChange={(e) => onChange({ ...framing, zoom: Number(e.target.value) })}
      />
      <IconZoomIn size={18} />
    </div>
  );
}
