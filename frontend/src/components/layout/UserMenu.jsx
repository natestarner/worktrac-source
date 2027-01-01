import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { queryClient } from '../../lib/queryClient';
import { getUnsyncedWriteCount } from '../../hooks/useOutboxCount';
import { useBackCloses } from '../../hooks/useBackCloses';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useHouseholdSwitch, unsyncedSwitchMessage } from '../../hooks/useHouseholdSwitch';
import { planIncludes } from '../../utils/planFeatures';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import { useGoPlus } from '../billing/PlanBadge';
import HuddleMark from '../shared/HuddleMark';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { TOUR_ANCHORS } from '../onboarding/tourSteps';
import { showsFamily } from '../family/familyAccess';
import { appReviewUrl, openInBrowser } from '../../lib/native';
import {
  IconClipboardList,
  IconCreditCard,
  IconHelp,
  IconHouse,
  IconLock,
  IconLogOut,
  IconMail,
  IconRepeat,
  IconScale,
  IconSliders,
  IconStar,
  IconUser,
  IconUsers,
} from '../shared/icons';

// `booting` is passed by AppShellSkeleton only. That skeleton renders a REAL Header so the
// boot paint matches the loaded one pixel-for-pixel -- but the tree it renders is guaranteed to
// be thrown away: ProtectedRoute swaps AppShellSkeleton for AppShell the moment auth resolves and
// the persisted state rehydrates, which unmounts this component and takes `open` with it.
//
// So a menu opened during boot closes itself, silently, with no indication the tap was discarded.
// Reload on a slow connection, tap your name, and the menu appears and then vanishes a beat later
// -- a full 2.7s window was measured under load. Disabling the trigger while booting turns that
// silently-dropped interaction into a well-defined wait: the control is visibly there (so the
// layout doesn't shift) and simply isn't armed until the app it belongs to is.
//
// It also makes the same race impossible for anything DRIVING the app rather than watching it:
// Playwright's actionability check waits for a disabled button, so a click issued mid-boot now
// lands after the real Header mounts instead of opening a menu that is about to disappear.
// See docs/incidents/2026-08-13-e2e-parallel-flakiness.md.
//
// `compact` is the phone's: a plain round button at the end of the person bar instead of the viewer's
// name in the logo row, which phones don't have. Never drawn as a person's circle, or it reads as one
// more person to switch to. The menu itself also takes in what left with that row: "Go Plus", and
// "Add a person" (`onAddPerson`), whose pill is scrolled out of sight in a household of three.
export default function UserMenu({ booting = false, compact = false, onAddPerson = null }) {
  const { people, logout, isAdmin, account, client } = useAuth();
  const goPlus = useGoPlus();
  const reviewUrl = appReviewUrl(client?.appStoreUrl);
  const vocab = accountVocab(account?.vocab);
  const { selfPersonId, isMember, isOwner } = useAccountAccess();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [pendingLogoutCount, setPendingLogoutCount] = useState(0);
  const containerRef = useRef(null);
  const buttonRef = useRef(null);
  const closeMenu = useCallback(() => setOpen(false), []);
  // Shared with the paused-login screen (useHouseholdSwitch's header has the rules): only the OTHER
  // households, a suspension-not-loss confirm when work is unsynced, and no connectivity branch.
  const { otherAccounts, switching, switchError, pendingSwitch, requestSwitch, confirmSwitch, cancelSwitch } =
    useHouseholdSwitch({ onSwitched: closeMenu });

  // The VIEWER's own name, not the household's primary -- for a member those are different
  // people, and showing the primary's name here read as "logged in as the owner" while actually
  // signed in as the member. Same fallback order as AppShell's default-active-person pick
  // (frontend-core.md): selfPersonId first, the primary as the fallback for an owner (whose
  // membership has no person of its own) or a v1 snapshot predating member logins.
  const displayName = people.find((p) => String(p.id) === String(selfPersonId))?.name
    || people.find((p) => p.isPrimary)?.name
    || 'Account';

  // No existing dropdown/click-outside primitive in the codebase (Modal.jsx is a
  // full-screen scrim, not an anchored menu) -- close on outside click, Escape or the browser's Back.
  const close = useCallback(() => {
    setOpen(false);
    setPendingLogoutCount(0);
    cancelSwitch();
  }, [cancelSwitch]);
  useBackCloses(close, open);
  useEffect(() => {
    if (!open) return;
    function handleClick(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) close();
    }
    function handleKey(e) {
      if (e.key === 'Escape') {
        close();
        buttonRef.current?.focus(); // the row the arrow keys were on goes with the menu
      }
      // A menu's own keys: up and down walk it, Home and End jump to its ends.
      const step = { ArrowDown: 1, ArrowUp: -1, Home: 'first', End: 'last' }[e.key];
      if (!step) return;
      const items = [...(containerRef.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') ?? [])];
      if (!items.length) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement);
      const next = step === 'first' ? 0 : step === 'last' ? items.length - 1 : at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length;
      items[next].focus();
    }
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, close]);

  function go(path) {
    setOpen(false);
    // Carries where they were when they opened the menu. Only Contact Us reads it (to record which
    // screen a bug report came from), but passing it for every item keeps one code path -- and a
    // route that ignores `state` is unaffected by its presence.
    navigate(path, { state: { from: location.pathname } });
  }

  function handleLogout() {
    // Guard against silently discarding queued offline writes: logging out clears this device's
    // outbox (a different household may log in next), so confirm inline if anything hasn't synced
    // yet (hardening #4 -- a forced 401 logout, by contrast, preserves the outbox to replay after
    // re-login; only this explicit user action discards). Reading the count off the app's singleton
    // client keeps this a pure local-state confirm, with no extra context dependency in the header.
    //
    // getUnsyncedWriteCount, NOT the banner's getQueuedWriteCount: the banner deliberately ignores
    // a write that is in flight on its first attempt (so a fast online write doesn't flash it), and
    // a write on the wire is exactly one this action would strip of its retry. Asking the display
    // predicate here left the last write of a drain unguarded.
    const queued = getUnsyncedWriteCount(queryClient);
    if (queued > 0) {
      setPendingLogoutCount(queued);
    } else {
      setOpen(false);
      logout();
    }
  }

  function confirmLogout() {
    setPendingLogoutCount(0);
    setOpen(false);
    logout();
  }

  return (
    <div ref={containerRef} className="account-menu" style={{ position: 'relative', minWidth: 0 }}>
      <button
        ref={buttonRef}
        onClick={() => setOpen((o) => !o)}
        disabled={booting}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={compact ? `${displayName}, account menu` : undefined}
        className={compact ? 'account-button pressable' : undefined}
        data-tour-anchor={TOUR_ANCHORS.ACCOUNT_MENU}
        style={compact ? undefined : {
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'none',
          border: 'none',
          color: 'var(--color-muted)',
          fontSize: 14,
          fontWeight: 600,
          cursor: 'pointer',
          padding: 8,
          maxWidth: '100%',
        }}
      >
        {compact ? (
          <span className="account-button-circle">
            <IconUser size={19} />
          </span>
        ) : (
          <>
        {/* Shortened with "…" when the header runs out of room: at 320px the logo, Go Plus and a
            long name were wider than the screen, and every tab scrolled sideways (Duet, Dec 13). */}
        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {displayName}
        </span>
        <span style={{ fontSize: 10, transform: open ? 'rotate(180deg)' : 'none' }}>&#9662;</span>
          </>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="account-menu-panel"
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            marginTop: 4,
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            boxShadow: '0 4px 16px rgba(0,0,0,0.16)',
            minWidth: 180,
            overflow: 'hidden',
            // Must beat --z-app-chrome: this panel hangs below the header, which is no longer
            // inside the sticky chrome, so it is the chrome it overlaps rather than the chrome's
            // own children. At an equal z-index the later-in-DOM chrome wins and eats the clicks.
            zIndex: 'var(--z-header-menu)',
          }}
        >
          {compact && goPlus && (
            <>
              <MenuItem mark label="Go Plus" onClick={() => go('/app/billing')} />
              <div style={{ borderTop: '1px solid var(--color-border)' }} />
            </>
          )}
          {/* Pro's entry point, and the ONE place ROSTER is asked about. The endpoint itself is
              gated on VIEW_OTHER_PEOPLE rather than on the plan (see PlanFeature.ROSTER): a roster
              of four people who live in the same house, sorted by who trained least recently, is
              not a useful screen, while a roster of forty clients is the whole product. That is a
              discovery decision rather than an access one for an owner or a manager.

              ⚠️ BUT A MEMBER IS EXCLUDED, and that half IS about access. The endpoint carries
              VIEW_OTHER_PEOPLE, which a private client does not hold -- so offering it to one would
              be a menu item that 403s. The javadoc on the endpoint used to claim a client would get
              a roster of just themselves; the interceptor refuses them before the service ever
              runs, and an e2e caught the gap.

              The label is the account's own noun -- "Clients" on Pro, "Athletes" when Team lands.
              Checked against every other label in this menu for the substring rule: it shares none
              with Profile / App Settings / Plan & billing / Help / Contact Us / Admin Portal /
              Sign out / Sign out anyway / Cancel, and none of them contains it. */}
          {/* First, and a menu item only (Nate, 2026-12-27): no tab, no card elsewhere. Who gets it is
              familyAccess.js, which the page asks too. A house, never a cluster of circles. */}
          {showsFamily(account, people) && <MenuItem icon={IconHouse} label="Family" onClick={() => go('/app/family')} />}
          {!isMember && planIncludes(account?.plan, 'ROSTER') && (
            <MenuItem icon={IconUsers} label={`${capitalize(vocab.member)}s`} onClick={() => go('/app/roster')} />
          )}
          {/* Per-PERSON, unlike everything else in this menu -- it opens on whoever is active in
              the person bar, which is how a trainer moves between clients without a second
              navigation concept. Shown to every ROLE once the plan grants it: a client writing
              their own weigh-in is half of what the feature is for, and that includes the owner's
              own person -- a trainer tracking their own bodyweight is the same feature turned on
              themselves, not a different one.

              ⚠️ PlanFeature.CHECK_INS, same ENTRY-POINT-ONLY shape as ROSTER just above: the route
              and CheckInController carry no plan check at all (a family logging a weigh-in is
              harmless), so this gates discovery, not access. Without it, Free and Plus saw a menu
              item that makes sense only once check-ins is a coaching workflow rather than a lone
              family member's private habit tracker.

              ⚠️ "Check-ins" and never "Notes". This is the third note concept in the app and
              "Notes" already exists elsewhere; Playwright matches accessible names as a substring,
              so the overlap would break unrelated specs. See coaching.md. */}
          {planIncludes(account?.plan, 'CHECK_INS') && (
            <MenuItem icon={IconClipboardList} label="Check-ins" onClick={() => go('/app/check-ins')} />
          )}
          {/* The person on screen's, like Check-ins, and only once it is on for them (App settings). */}
          {people.some((p) => p.bodyWeightOn) && <BodyWeightItem people={people} onClick={() => go('/app/body-weight')} />}
          {/* Icons and sentence case (Duet loop 5, N26): "App settings", "Contact us", and "Sign
              out" set apart at the bottom. */}
          <MenuItem icon={IconUser} label="Profile" onClick={() => go('/app/profile')} />
          {/* "Add a person", as on Profile, never "Add person": that is the pill's own name. */}
          {onAddPerson && !isMember && (
            <OfflineDisabledWrap explain message="Adding a person needs a connection.">
              <MenuItem
                icon={IconUsers}
                label="Add a person"
                onClick={() => {
                  setOpen(false);
                  onAddPerson();
                }}
              />
            </OfflineDisabledWrap>
          )}
          <MenuItem icon={IconSliders} label="App settings" onClick={() => go('/app/settings')} />
          {/* "Plan & billing" -- checked against every other label on this screen for the
              substring rule below. It shares none, and crucially it is NOT "Upgrade to Plus":
              that string is the billing screen's own primary button, and a Free household
              standing on /app/billing would then have two controls with the same accessible
              name. The header badge is "Go Plus" for the same reason. */}
          {/* Owner-only: a client or assistant can change nothing here, and a client must not
              read the trainer's renewal date or client count (Pro test pass, 2026-12-05). */}
          {isOwner && <MenuItem icon={IconCreditCard} label="Plan & billing" onClick={() => go('/app/billing')} />}
          {/* Help sits directly above Contact Us so the menu reads as an escalation ladder:
              answer it yourself, then ask a human. Both labels deliberately share no substring
              with Profile / App Settings / Admin Portal / Sign out / Sign out anyway / Cancel --
              Playwright matches accessible names as a case-insensitive substring, so an
              overlapping label here breaks specs elsewhere on this screen. "Help" is also
              checked against the Trends "?" buttons, whose names are full sentences
              ("What your calendar shows") and contain no "help". */}
          <MenuItem icon={IconHelp} label="Help" onClick={() => go('/app/help')} />
          <MenuItem icon={IconMail} label="Contact us" onClick={() => go('/app/contact')} />
          {/* The App Store's "write a review" page, always on hand beside Contact Us: praise goes
              one way, a problem the other, and neither is gated on the other. Only in the App
              Store app with the listing URL configured (appReviewUrl is null otherwise), so the
              web menu is unchanged. Opens in the App Store app itself, not the in-app sheet. */}
          {reviewUrl && (
            <MenuItem
              icon={IconStar}
              label="Rate Huddle"
              onClick={() => {
                setOpen(false);
                openInBrowser(reviewUrl);
              }}
            />
          )}
          {isAdmin && (
            <>
              <div style={{ borderTop: '1px solid var(--color-border)' }} />
              <MenuItem icon={IconLock} label="Admin Portal" onClick={() => go('/admin')} />
            </>
          )}
          {otherAccounts.length > 0 && (
            <>
              <div style={{ borderTop: '1px solid var(--color-border)' }} />
              {/* "Switch to" rather than "Switch household": Playwright matches accessible names
                  as a case-insensitive SUBSTRING, and every label in this menu is deliberately
                  non-overlapping (see the Help/Contact Us comment above). Naming each household
                  also removes a step -- with two households the menu IS the picker. */}
              {otherAccounts.map((other) => (
                <MenuItem
                  key={other.accountId}
                  icon={IconRepeat}
                  label={`Switch to ${other.accountName}`}
                  disabled={switching}
                  onClick={() => requestSwitch(other)}
                />
              ))}
              {switchError && (
                <p role="alert" style={{ margin: 0, padding: '0 16px 12px', fontSize: 13, color: 'var(--color-muted)' }}>
                  {switchError}
                </p>
              )}
            </>
          )}
          <div style={{ borderTop: '1px solid var(--color-border)' }} />
          {pendingSwitch ? (
            <div role="alertdialog" aria-label="Unsynced changes" style={{ padding: '12px 16px' }}>
              {/* ⚠️ SUSPENSION, NOT DESTRUCTION -- and this is deliberately NOT logout's wording.
                  Logging out clears this device's outbox; switching household does not. The
                  outgoing household's queued writes stay on their own IndexedDB key (adoptOutboxScope
                  flips the scope pointer BEFORE evicting the mutation cache), so they are waiting,
                  not lost, and switching back restores and syncs them.

                  Reusing "will be lost" here would tell someone their work is about to be destroyed
                  when it is not, which is its own kind of bug -- it would push people into waiting
                  out a sync they never needed to wait for. Same getUnsyncedWriteCount source as
                  logout (the safety count, never the banner's display count), much lower severity. */}
              <div style={{ fontSize: 13, color: 'var(--color-text)', marginBottom: 10 }}>
                {unsyncedSwitchMessage(pendingSwitch.count)}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button role="menuitem" onClick={confirmSwitch} style={cancelInlineStyle}>
                  Switch anyway
                </button>
                <button onClick={cancelSwitch} style={cancelInlineStyle}>
                  Stay here
                </button>
              </div>
            </div>
          ) : pendingLogoutCount > 0 ? (
            <div role="alertdialog" aria-label="Unsynced changes" style={{ padding: '12px 16px' }}>
              <div style={{ fontSize: 13, color: 'var(--color-text)', marginBottom: 10 }}>
                {pendingLogoutCount === 1 ? '1 change hasn’t' : `${pendingLogoutCount} changes haven’t`} synced yet
                and will be lost if you sign out.
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button role="menuitem" onClick={confirmLogout} style={dangerButtonStyle}>
                  Sign out anyway
                </button>
                <button onClick={() => setPendingLogoutCount(0)} style={cancelInlineStyle}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <MenuItem icon={IconLogOut} label="Sign out" onClick={handleLogout} muted />
          )}
        </div>
      )}
    </div>
  );
}

const dangerButtonStyle = {
  flex: 1,
  padding: '8px 10px',
  background: 'var(--color-danger-fill)',
  color: '#fff',
  border: 'none',
  borderRadius: 8,
  fontSize: 13,
  fontWeight: 700,
  cursor: 'pointer',
};

const cancelInlineStyle = {
  padding: '8px 10px',
  background: 'none',
  border: '1px solid var(--color-border)',
  borderRadius: 8,
  fontSize: 13,
  fontWeight: 600,
  color: 'var(--color-muted)',
  cursor: 'pointer',
};

function BodyWeightItem({ people, onClick }) {
  const { activePersonId } = useAppState();
  if (!people.find((p) => String(p.id) === String(activePersonId))?.bodyWeightOn) return null;
  return <MenuItem icon={IconScale} label="Body weight" onClick={onClick} />;
}

// An icon (decoration, aria-hidden) before the label, which stays the item's whole accessible name.
// `muted`: Sign out, quieter than the places the menu goes. `mark`: the Huddle mark in the icon's place.
function MenuItem({ label, onClick, disabled = false, 'aria-disabled': unavailable, title, icon: ItemIcon = null, muted = false, mark = false }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      aria-disabled={unavailable}
      title={title}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-3)',
        width: '100%',
        minHeight: 44,
        textAlign: 'left',
        background: 'none',
        border: 'none',
        padding: '10px 16px',
        fontSize: 14,
        fontWeight: 600,
        color: muted ? 'var(--color-muted)' : mark ? 'var(--color-accent-text)' : 'var(--color-text)',
        cursor: disabled || unavailable ? 'not-allowed' : 'pointer',
        opacity: disabled || unavailable ? 0.5 : 1,
      }}
    >
      {mark && <HuddleMark size={18} />}
      {ItemIcon && (
        <span style={{ color: 'var(--color-muted)', display: 'inline-flex' }}>
          <ItemIcon size={18} />
        </span>
      )}
      {label}
    </button>
  );
}
