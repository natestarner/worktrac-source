import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useUI } from '../../context/UIContext';
import { useLiveSession } from '../../hooks/useLiveSession';
import { useRestTimerPreference } from '../../hooks/useRestTimerPreference';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useReopen } from '../../hooks/useReopen';
import { DEFAULT_REST_TARGET_SECONDS } from '../../utils/restTarget';
import AddPersonModal from '../shared/AddPersonModal';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { TOUR_ANCHORS } from '../onboarding/tourSteps';
import UserMenu from './UserMenu';
import { usePillGlide } from './usePillGlide';
import PersonCircle from '../shared/PersonCircle';

// The pill itself, with no data of its own: the person bar's pill (below) and the routine review's
// person tabs (TimedReview, the review hand-off: "make those person pills the same as the main person
// tabs") both draw this one, so the two cannot drift.
//
// The near-term design (Duet loop 4, Dec 21): each person's circle is their own color
// (PersonCircle), so the pill and the player match; the selected pill is RAISED and neutral
// (surface, the app's shadow, a hairline, full-ink name) and the others sit back in muted text. No
// person-colour wash and no orange block (Nate, Dec 21): the colour means "who", the raise means
// "selected", and the orange stays for buttons and the rest ring. Styles are classes in index.css
// ("Person pills").
//
// `ring` hangs around the circle, 2px clear of it (touching, an orange ring vanished into a warm
// circle). `dot` is the open-workout dot, drawn on the circle's lower corner by CSS but kept AFTER the
// name in the DOM: the button's accessible name stays "Resting Nate Workout in progress", which e2e
// specs read. `children` follow the name (the review's count).
export function PersonPillButton({ personId, name, active, onClick, ring = null, dot = null, children, className = '', ...rest }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      data-person={personId}
      title={name}
      className={`person-pill pressable${active ? ' person-pill--on' : ''}${className ? ` ${className}` : ''}`}
      {...rest}
    >
      {/* position: relative purely so the ring can hang OUTSIDE this circle without costing any
          layout -- it paints into the padding the pill already has, so a pill does not resize when
          someone starts resting. */}
      <span className="person-pill-avatar-wrap">
        {ring}
        <PersonCircle personId={personId} size={26} className="person-pill-avatar" />
      </span>
      <span className="person-pill-name">{name}</span>
      {dot}
      {children}
    </button>
  );
}

function PersonPill({ person, active, onSelect }) {
  const { session } = useLiveSession(person.id);
  // restTimers is defaulted because it is read during RENDER: a context missing it would throw
  // rather than degrade, and this component renders in the chrome that every screen depends on.
  const { restTimers = {} } = useUI();
  const [restEnabled] = useRestTimerPreference(person.id);
  const isLive = !!session;

  // EVERY person's ring, not just the active one's -- that is the whole point. In a shared
  // household workout the device sits in front of whoever is lifting, so before this the only
  // person who could see a rest timer was the one who didn't need to look it up. The bar at the
  // bottom speaks for the active person; these rings answer "is anyone ELSE ready to go".
  // Only while their workout is open: one ended or deleted on another device takes its session away here
  // but not the timer this device started, and the ring stayed beside someone with no workout (Duet,
  // 2026-12-25). SessionBar's clock already goes with the session.
  const restTimer = restEnabled && isLive ? restTimers[person.id] : null;
  const restTarget = restTimer?.targetSeconds || DEFAULT_REST_TARGET_SECONDS;
  const restProgress = restTimer ? Math.min(1, restTimer.elapsed / restTarget) : 0;
  const restDone = !!restTimer && restTimer.elapsed >= restTarget;

  return (
    <PersonPillButton
      personId={person.id}
      name={person.name}
      active={active}
      onClick={onSelect}
      ring={
        restTimer && (
          <span
            className={`pill-rest-ring${restDone ? ' pill-rest-ring-done' : ''}`}
            role="img"
            aria-label={restDone ? 'Rest ready' : 'Resting'}
            style={{ '--rest-progress': restProgress }}
          />
        )
      }
      dot={
      /* The green dot means "this person has an open workout", and the ring above means "this
          person is resting". Neither subsumes the other: someone mid-SET has a session and no ring,
          rest is transient where a session is an hour, and a person whose rest timer is switched
          off never gets a ring at all. The ring is therefore never green -- green on a pill means
          exactly one thing.

          data-testid because three e2e specs used to assert this dot by COUNTING the pill's <span>
          children, which the ring's wrapper would silently break.

          On the circle's lower corner, where iOS puts a status badge, with a 2px ring in the colour
          behind it: that ring is what keeps it apart from a green person colour, so it stays. */
        isLive && (
          <span
            data-testid="live-session-dot"
            className="person-pill-dot"
            title="Workout in progress"
            aria-label="Workout in progress"
            role="img"
          />
        )
      }
    />
  );
}

// Clear of the edge's fade, with a little of the next pill showing that there is one.
const PILL_MARGIN_PX = 40;

const ADD_SHEET = 'add-person-bar';

// `withAccount`: the phone layout, where this is the app's one top row and ends in the account button
// (AppShell.jsx).
export default function PersonPillBar({ withAccount = false }) {
  const { people } = useAuth();
  const { activePersonId, selectPerson } = useAppState();
  const { isMember } = useAccountAccess();
  const [showAddPerson, setShowAddPerson] = useState(false);
  // What was typed before a tap on "Unlock with Plus" in the sheet, when they come back to it.
  const [left, setLeft] = useState(null);
  useReopen(ADD_SHEET, (reopened) => {
    setLeft(reopened);
    setShowAddPerson(true);
  });
  function closeAddPerson() {
    setShowAddPerson(false);
    setLeft(null);
  }
  const [pillRowRef, moreRight, measureRow] = useMoreToTheRight([people.length, isMember]);

  // Whoever is selected is on screen: a big household's row is wider than the phone and always opened
  // at its left end, so after a reload the ninth person was selected and nowhere to be seen. The row
  // alone moves (scrollIntoView would move the page too), and only when the pill is not wholly in it.
  // Again when the window changes size: turning the phone back upright left the pill cut off.
  useLayoutEffect(() => {
    function showSelected() {
      const row = pillRowRef.current;
      const pill = row?.querySelector('[aria-pressed="true"]');
      if (!pill) return;
      const view = row.getBoundingClientRect();
      const box = pill.getBoundingClientRect();
      if (box.left < view.left) row.scrollLeft += box.left - view.left - PILL_MARGIN_PX;
      else if (box.right > view.right) row.scrollLeft += box.right - view.right + PILL_MARGIN_PX;
    }
    showSelected();
    window.addEventListener('resize', showSelected);
    return () => window.removeEventListener('resize', showSelected);
  }, [pillRowRef, activePersonId, people.length]);
  usePillGlide(pillRowRef, activePersonId);

  return (
    <>
      <div
        className={`person-pill-bar${withAccount ? ' person-pill-bar--account' : ''}`}
        // Anchors the WHOLE bar, not just "+ Add person" -- tour step 2's copy covers adding AND
        // switching, and this makes the step render identically for a one-person household (a
        // single always-active pill) and a five-person one. Also survives the bar's own move in
        // the DOM between the two household-size positions (AppShell.jsx): a plain attribute is
        // remount-safe where a ref registry would need re-registering. See tourSteps.js.
        data-tour-anchor={TOUR_ANCHORS.PEOPLE_BAR}
        data-more-right={moreRight ? 'true' : undefined}
      >
        {/* The row scrolls inside the bar, so the bar can draw a fade over its right edge while
            more pills sit past it (the hand-off: "+ Add person" used to look cut off). */}
        <div className="person-pill-scroll" ref={pillRowRef} onScroll={measureRow}>
        {people.map((p) => (
          <PersonPill key={p.id} person={p} active={p.id === activePersonId} onSelect={() => selectPerson(p.id)} />
        ))}
        {/* MANAGE_PEOPLE is owner-only, and a member has no path to it at all -- the server's
            PersonController refuses the create outright. Hidden rather than disabled, the same
            call ProfileTab's People section already makes: a control the server will always
            refuse is noise, not a courtesy (member-access.md's "a control the server will refuse
            must not be offered"). Before this the button rendered for a member, the modal opened,
            and Save landed on a 403 with no path forward. */}
        {!isMember && (
        <OfflineDisabledWrap explain message="Adding a person needs a connection.">
          {/* The literal "+ " stays. It was tempting to swap it for the IconPlus glyph
              along with the emoji elsewhere, but a text plus is a standard button
              convention that renders identically on every platform and inherits colour
              and weight -- it was never part of the emoji problem. Swapping it would
              also change this button's accessible name, which 17 e2e specs select by. */}
          <button
            onClick={() => setShowAddPerson(true)}
            className="pressable pressable-subtle"
            style={{
              flexShrink: 0,
              minHeight: 44,
              padding: 'var(--space-2) var(--space-4)',
              borderRadius: 'var(--radius-full)',
              border: '1px dashed var(--color-faint)',
              background: 'none',
              color: 'var(--color-muted)',
              fontSize: 'var(--text-sm)',
              fontWeight: 'var(--weight-semibold)',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            + Add person
          </button>
        </OfflineDisabledWrap>
        )}
        </div>
        {withAccount && <UserMenu compact onAddPerson={() => setShowAddPerson(true)} />}
      </div>
      {showAddPerson && <AddPersonModal sheet={ADD_SHEET} left={left} onClose={closeAddPerson} />}
    </>
  );
}

// Whether the pill row has more to show past its right edge: on a resize (a rotation, a pill growing
// a ring) and on every scroll; re-observed when the pills themselves change (`deps`). Local state is fine across the bar's remount between household sizes
// (frontend-core.md): it is re-measured on mount.
function useMoreToTheRight(deps) {
  const ref = useRef(null);
  const [more, setMore] = useState(false);
  const update = () => {
    const el = ref.current;
    if (!el) return;
    setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  };
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    update();
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-observe when the pills change
  }, deps);
  return [ref, more, update];
}
