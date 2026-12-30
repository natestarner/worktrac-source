import Header from '../layout/Header';
import TabsNav from '../layout/TabsNav';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import Skeleton from './Skeleton';

// Shown while the initial /api/auth/me call is in flight, before we know whether the
// user is authenticated. Header and TabsNav are pure chrome with no data dependency, so
// they're rendered for real (guaranteed to match pixel-for-pixel); only the person-pill
// row and the Log tab's default content -- both of which depend on data we don't have
// yet -- are faked, sized to match PersonPillBar/ExercisePicker's real CSS.
//
// "Rendered for real" is about PIXELS, not behaviour. This whole tree is discarded the instant
// ProtectedRoute flips to AppShell, so any state a person creates in it is lost -- hence
// `booting` on the Header, which leaves the account control visible but unarmed rather than
// letting someone open a menu that is about to be unmounted. If you add another interactive
// control here, it needs the same treatment. See UserMenu.jsx. The tabs are the exception: a tap on one is
// an address, which survives the swap, and ProtectedRoute waits for a tap in progress before swapping.
//
// A phone has no logo row, and its one top row is the people and the account button (AppShell.jsx), so
// the skeleton draws that instead: the page must not jump when the real one arrives.
export default function AppShellSkeleton() {
  const phone = usePhoneLayout();
  return (
    <div style={{ minHeight: 'var(--viewport-min-height)', background: 'var(--color-bg)' }}>
      {phone ? (
        <div className="person-pill-bar person-pill-bar--account" style={{ borderBottom: '1px solid var(--color-border)' }}>
          <div className="person-pill-scroll">
            <Skeleton width={90} height={44} radius={999} />
            <Skeleton width={84} height={44} radius={999} />
          </div>
          <span className="account-button">
            <Skeleton width={36} height={36} radius={999} />
          </span>
        </div>
      ) : (
        <>
          <Header booting />

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '14px 24px',
              background: 'var(--color-surface)',
              borderBottom: '1px solid var(--color-border)',
            }}
          >
            <Skeleton width={120} height={42} radius={999} />
            <Skeleton width={100} height={42} radius={999} />
            <Skeleton width={128} height={37} radius={999} />
          </div>
        </>
      )}

      <TabsNav />

      <div style={{ maxWidth: 840, margin: '0 auto', padding: phone ? 'var(--space-5) 24px 0' : '0 24px' }}>
        <Skeleton width="100%" height={46} radius={14} style={{ marginBottom: 18 }} />
        <Skeleton width={90} height={12} style={{ marginBottom: 10 }} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 20 }}>
          <Skeleton width={110} height={46} radius={14} />
          <Skeleton width={140} height={46} radius={14} />
          <Skeleton width={96} height={46} radius={14} />
        </div>
        <Skeleton width={120} height={12} style={{ marginBottom: 10 }} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Skeleton width={128} height={46} radius={14} />
          <Skeleton width={104} height={46} radius={14} />
          <Skeleton width={150} height={46} radius={14} />
          <Skeleton width={90} height={46} radius={14} />
        </div>
      </div>
    </div>
  );
}
