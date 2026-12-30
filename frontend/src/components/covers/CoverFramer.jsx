import { useEffect, useRef, useState } from 'react';
import { ZOOM_MAX, framingStyle, movedBy, roomToMove, zoomedBy } from '../../utils/coverPhoto';
import IconButton from '../shared/IconButton';
import { IconZoomIn, IconZoomOut } from '../shared/icons';

const NUDGE = 0.04;
const KEYS = { ArrowLeft: [-NUDGE, 0], ArrowRight: [NUDGE, 0], ArrowUp: [0, -NUDGE], ArrowDown: [0, NUDGE] };

// The photo in its shape, moved with a finger, a mouse or the arrow keys, and zoomed with two fingers or a wheel
// (or ZoomSlider under the card). `framing` always fills the shape: `onChange` hands on what was asked for and
// its owner clamps it (utils/coverPhoto.js).
//
// The hint stays until the photo has moved, and never offers a drag that would do nothing: a photo already in the
// cover's shape has to be zoomed first.
export default function CoverFramer({ photo, framing, onChange, onUnreadable }) {
  const box = useRef(null);
  const fingers = useRef(new Map());
  const [start] = useState(framing);
  const ratio = photo.width / photo.height;
  // What a gesture moves on from: two moves can land before the screen draws the first.
  const at = useRef(framing);
  at.current = framing;
  const moved = ['x', 'y', 'zoom'].some((key) => framing[key] !== start[key]);
  const zoomWord = window.matchMedia?.('(pointer: fine)').matches ? 'scroll' : 'pinch';
  const room = roomToMove(framing, ratio);
  const hint = room.across || room.down ? `Drag to move, ${zoomWord} to zoom` : `${zoomWord === 'scroll' ? 'Scroll' : 'Pinch'} to zoom, then drag`;
  const change = (next) => {
    at.current = next;
    onChange(next);
  };

  // React listens for wheels passively, and this one must not scroll the sheet too.
  const zoomBy = useRef(null);
  zoomBy.current = (times, x, y) => {
    const shape = box.current.getBoundingClientRect();
    const point = { x: (x - shape.left) / (shape.width || 1), y: (y - shape.top) / (shape.height || 1) };
    change(zoomedBy(at.current, times, point, ratio));
  };
  useEffect(() => {
    const node = box.current;
    const onWheel = (e) => {
      e.preventDefault();
      zoomBy.current(Math.exp(-e.deltaY / 400), e.clientX, e.clientY);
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
    if (pinching) {
      const [a, b] = [...fingers.current.values()];
      zoomBy.current(spread() / before, (a.x + b.x) / 2, (a.y + b.y) / 2);
    }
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
      // With nothing above or below to bring in, a finger drawn up scrolls the sheet, as everywhere else.
      style={{ touchAction: room.down ? 'none' : 'pan-y' }}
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
      <span className={`cover-framer-hint${moved ? ' cover-framer-hint--gone' : ''}`} aria-hidden="true">
        {hint}
      </span>
    </div>
  );
}

const STEP = 0.25;

export function ZoomSlider({ framing, onChange, disabled }) {
  const by = (step) => () => onChange({ ...framing, zoom: framing.zoom + step });
  return (
    <div className="cover-zoom">
      <IconButton icon={IconZoomOut} label="Zoom out" onClick={by(-STEP)} disabled={disabled || framing.zoom <= 1} />
      <input
        type="range"
        min={1}
        max={ZOOM_MAX}
        step={0.01}
        value={framing.zoom}
        disabled={disabled}
        aria-label="Zoom"
        aria-valuetext={`${Math.round(framing.zoom * 100)}%`}
        style={{ '--zoomed': `${((framing.zoom - 1) / (ZOOM_MAX - 1)) * 100}%` }}
        onChange={(e) => onChange({ ...framing, zoom: Number(e.target.value) })}
      />
      <IconButton icon={IconZoomIn} label="Zoom in" onClick={by(STEP)} disabled={disabled || framing.zoom >= ZOOM_MAX} />
    </div>
  );
}
